// La venta en la caja: el pedido en curso, guardarlo o cobrarlo, y lo que le pasa a uno guardado: cobrar su saldo,
// editarlo, entregarlo, cancelarlo y sus papeles. Une OrderService con la impresora.
// El pedido en curso y la edición a medias de uno guardado viven aquí, en memoria (ADR-004): si la ventana se cae o cambia el
// usuario, siguen. Si se cierra la app o se va la luz, se pierden (TRAMPAS).

import type {
  CancelInput, CancelledOrder, ChargedOrder, ChargeInput, CollectedOrder, CollectInput, CorrectMethodInput, EditDraftInput, OrderDetail, OrderDraftInput, OrderSummary,
  PaperStatus, SavedOrder, SaleState, UpdatedOrder, UpdateInput,
} from '@pos/contracts';
import { orderBalance, orderTotal, paymentStatus, sumCents, type Order } from '@pos/core';
import type { Printer, PrintJob } from '../devices/printer';
import { PosError } from '../errors';
import type { Logger } from '../log';
import type { Audit } from './audit';
import type { Clock } from './auth';
import { billJob, cancelledJob, collectedJob, editedJob, kitchenJob, newOrderJob, reprintTicketJob, savedOrderJob } from './order-job';
import { cancelRefunds, type CreatedOrder, type OrderInput, type OrderService } from './orders';

export interface SaleDeps {
  readonly orders: Pick<OrderService, 'create' | 'get' | 'getVersioned' | 'collect' | 'update' | 'setDelivered' | 'cancel' | 'correctMethod' | 'listOpen' | 'operatorNames'>;
  readonly printer: Printer;
  readonly session: { current(): { readonly id: string } | null };
  readonly audit: Audit;
  readonly log: Pick<Logger, 'error'>;
  /** Cambió un pedido guardado: la lista de Comandas se vuelve a leer. */
  readonly onOrdersChanged?: () => void;
  readonly now?: Clock;
}

export class SaleService {
  #draft: OrderDraftInput | null = null;
  #edit: EditDraftInput | null = null;
  #lastFolio: number | null = null;

  constructor(private readonly deps: SaleDeps) {}

  state(): SaleState {
    return { draft: this.#draft, lastFolio: this.#lastFolio, ...(this.#edit ? { edit: this.#edit } : {}) };
  }

  keepEdit(edit: EditDraftInput | null): void {
    this.#edit = edit;
  }

  keep(draft: OrderDraftInput): void {
    this.#draft = draft;
  }

  /** Guarda sin cobrar (mesa, comanda o encargo) y manda sus papeles sin esperarlos. */
  save(input: OrderDraftInput): SavedOrder {
    requireTable(input);
    const { order, isNew, missingDepositCents } = this.#create({ ...input, payments: [] });
    return { folio: order.folio, papers: isNew ? this.#print(order, savedOrderJob) : 'none', missingDepositCents };
  }

  /** Guarda y cobra un pedido nuevo, completo o con anticipo. Un reintento no cobra ni imprime otra vez. */
  charge({ order: input, payments, paysInFull, printTicket }: ChargeInput): ChargedOrder {
    if (!paysInFull) requireTable(input); // con saldo queda abierto, como una mesa
    const { order, isNew, missingDepositCents } = this.#create({ ...input, payments, paysInFull });
    return {
      folio: order.folio,
      papers: isNew ? this.#print(order, (saved) => newOrderJob(saved, { printTicket })) : 'none',
      missingDepositCents,
      balanceCents: orderBalance(orderTotal(order.lines), order.payments).balanceCents,
      changeCents: changeOf(order, payments),
    };
  }

  list(): OrderSummary[] {
    return this.deps.orders.listOpen().map((order) => ({ ...order, kitchen: this.deps.printer.kitchenState(order.id) }));
  }

  detail(id: string): OrderDetail {
    const { order, version } = this.deps.orders.getVersioned(id);
    const totalCents = orderTotal(order.lines);
    return {
      version, order, totalCents, ...orderBalance(totalCents, order.payments), paymentStatus: paymentStatus(totalCents, order.payments),
      kitchen: this.deps.printer.kitchenState(id), operators: this.deps.orders.operatorNames(order),
    };
  }

  /** Cobra el saldo de un pedido guardado. Un reintento no cobra ni imprime otra vez. */
  collect({ printTicket, ...input }: CollectInput): CollectedOrder {
    const { order, isNew } = this.deps.orders.collect(input);
    const changeCents = changeOf(order, input.payments);
    const papers = isNew ? this.#print(order, (saved) => collectedJob(saved, { printTicket, hasCash: changeCents !== null })) : 'none';
    if (isNew) this.#changed();
    return {
      folio: order.folio, papers, balanceCents: orderBalance(orderTotal(order.lines), order.payments).balanceCents, changeCents, isDelivered: order.deliveredAt !== null,
    };
  }

  /**
   * Guarda la edición y manda a cocina lo que cambió, con el ticket y el cajón en el mismo trabajo. Un reintento responde lo
   * guardado, sin otro papel.
   */
  update(input: UpdateInput): UpdatedOrder {
    const state = this.deps.printer.kitchenState(input.order.id); // antes de guardar: después, el cambio ya cuenta como faltante
    const { before, order, isNew, missingDepositCents } = this.#auditDenied('orders.update', input.order.id, () => this.deps.orders.update(input));
    if (this.#edit?.order.id === order.id) this.#edit = null;
    const changeCents = changeOf(order, input.payment?.payments ?? []);
    const refundIds = input.refund?.refunds.map(({ id }) => id) ?? [];
    const cashCents = sumCents(order.payments.filter((p) => p.method === 'cash' && refundIds.includes(p.id)).map((p) => p.amountCents));
    let kitchen: UpdatedOrder['kitchen'] = 'none';
    const papers = isNew
      ? this.#print(order, (saved) => {
          const edited = editedJob(before, saved, { state, printTicket: input.payment?.printTicket ?? null, hasCash: changeCents !== null || cashCents > 0, printedAt: this.#now() });
          kitchen = edited.kitchen;
          return edited.job;
        })
      : 'none';
    if (isNew) this.#changed();
    return {
      folio: order.folio, papers, kitchen, missingDepositCents, balanceCents: orderBalance(orderTotal(order.lines), order.payments).balanceCents,
      changeCents, isDelivered: order.deliveredAt !== null, cashCents,
    };
  }

  setDelivered(id: string, delivered: boolean): void {
    if (this.deps.orders.setDelivered(id, delivered).isNew) this.#changed();
  }

  /**
   * Cancela, devuelve lo pagado y avisa a cocina si ya tenía la orden, o si está en espera: «CANCELADO» sale detrás de ella.
   * Uno ya entregado no se avisa. Un reintento responde lo mismo, sin otro papel ni cajón.
   */
  cancel(input: CancelInput): CancelledOrder {
    const { order, isNew } = this.#auditDenied('orders.cancel', input.id, () => this.deps.orders.cancel(input));
    const refunds = cancelRefunds(order).map(({ method, amountCents }) => ({ method, amountCents }));
    const cashCents = sumCents(refunds.filter((r) => r.method === 'cash').map((r) => r.amountCents));
    const papers = isNew
      ? this.#print(order, (saved) => cancelledJob(saved, {
          tellKitchen: saved.deliveredAt === null && this.deps.printer.kitchenState(saved.id) !== 'never', hasCash: cashCents > 0, printedAt: this.#now(),
        }))
      : 'none';
    if (isNew) this.#changed();
    return { folio: order.folio, papers, refunds, cashCents };
  }

  /** Corrige cómo se registró un pago. No saca papel ni abre el cajón: el dinero no se mueve. */
  correctMethod(input: CorrectMethodInput): void {
    if (this.deps.orders.correctMethod(input).isNew) this.#changed();
  }

  /** «Imprimir cuenta»: lo que se debe hasta ahora. No cobra ni cierra nada. */
  printBill(id: string): void {
    const order = this.deps.orders.get(id);
    if (order.cancelledAt !== null) throw new PosError('CONFLICTO', `El pedido ${order.folio} está cancelado.`);
    this.#requirePrinter();
    this.#send(order, billJob(order));
    this.#auditPaper('cuenta.impresa', order);
  }

  /** «Reimprimir ticket»: el del cliente, como está hoy. Sale también de un pedido cerrado o cancelado. */
  reprintTicket(id: string): void {
    const order = this.deps.orders.get(id);
    this.#requirePrinter();
    this.#send(order, reprintTicketJob(order));
    this.#auditPaper('ticket.reimpreso', order);
  }

  /** «Mandar a cocina»: la orden que nunca salió (un encargo, o una que se canceló). */
  sendKitchen(id: string): void {
    const order = this.#kitchenOrder(id);
    if (order.cancelledAt !== null) throw new PosError('CONFLICTO', `El pedido ${order.folio} está cancelado.`);
    if (this.deps.printer.kitchenState(id) !== 'never') {
      throw new PosError('CONFLICTO', `La orden de cocina del pedido ${order.folio} ya salió. Usa «Reimprimir cocina».`);
    }
    this.#printKitchen(order, false);
  }

  /** «Reimprimir cocina»: la que ya salió, o que no se sabe si salió. */
  reprintKitchen(id: string): void {
    const order = this.#kitchenOrder(id);
    if (this.deps.printer.kitchenState(id) === 'never') {
      throw new PosError('CONFLICTO', `La orden de cocina del pedido ${order.folio} no ha salido. Usa «Mandar a cocina».`);
    }
    this.#printKitchen(order, true);
  }

  #kitchenOrder(id: string): Order {
    const order = this.deps.orders.get(id);
    this.#requirePrinter();
    if (this.deps.printer.kitchenState(id) === 'pending') {
      throw new PosError('CONFLICTO', `La orden de cocina del pedido ${order.folio} está en espera. Revisa la impresora.`);
    }
    return order;
  }

  #printKitchen(order: Order, isReprint: boolean): void {
    this.#send(order, kitchenJob(order, { isReprint, printedAt: this.#now() }));
    this.#auditPaper(isReprint ? 'cocina.reimpresa' : 'cocina.mandada', order);
  }

  #auditPaper(action: string, order: Order): void {
    this.deps.audit({ action, operatorId: this.deps.session.current()?.id ?? null, entity: 'orders', entityId: order.id, data: { folio: order.folio } });
  }

  #now(): string {
    return new Date((this.deps.now ?? Date.now)()).toISOString();
  }

  #requirePrinter(): void {
    if (!this.deps.printer.configured) throw new PosError('CONFLICTO', 'No hay impresora elegida en esta caja.');
  }

  #changed(): void {
    this.deps.onOrdersChanged?.();
  }

  /** El permiso depende del pedido, así que el canal no puede exigirlo: el intento negado se anota aquí, como en los demás. */
  #auditDenied<T>(canal: string, entityId: string, run: () => T): T {
    try {
      return run();
    } catch (err) {
      if (err instanceof PosError && err.code === 'SIN_PERMISO') {
        this.deps.audit({ action: 'acceso.negado', operatorId: this.deps.session.current()?.id ?? null, entity: 'orders', entityId, data: { canal } });
      }
      throw err;
    }
  }

  #create(input: OrderInput): CreatedOrder {
    const created = this.deps.orders.create(input);
    if (this.#draft?.id === created.order.id) this.#draft = null;
    this.#lastFolio = created.order.folio;
    if (created.isNew) this.#changed();
    return created;
  }

  /** El pedido ya está guardado: aquí nada puede fallar hacia afuera. */
  #print(order: Order, jobFor: (order: Order) => PrintJob | null): PaperStatus {
    try {
      const job = jobFor(order);
      // Un encargo sin ticket no lleva papel, pero si entró efectivo sí abre el cajón.
      if (!job || (!job.ticket && !job.kitchen && !job.drawer)) return 'none';
      if (!this.deps.printer.configured) return 'unconfigured';
      this.#send(order, job);
      return 'queued';
    } catch (err) {
      this.deps.log.error(`[venta] no se pudo preparar la impresión del pedido ${order.folio}`, err);
      return 'failed';
    }
  }

  #send(order: Order, job: PrintJob): void {
    this.deps.printer.print(job).catch((err: unknown) => this.deps.log.error(`[venta] impresión del pedido ${order.folio}`, err));
  }
}

/** El cambio de los pagos en efectivo de un cobro. null si no hubo efectivo. */
function changeOf(order: Order, charged: ReadonlyArray<{ readonly id: string }>): number | null {
  const cash = order.payments.filter((p) => p.method === 'cash' && charged.some(({ id }) => id === p.id));
  return cash.length > 0 ? sumCents(cash.map((p) => (p.receivedCents ?? p.amountCents) - p.amountCents)) : null;
}

/** Una mesa abierta necesita su nombre para encontrarla después. */
function requireTable(input: OrderDraftInput): void {
  if (input.serviceType === 'dine_in' && !input.customerName?.trim()) throw new PosError('VALIDACION', 'Escribe la mesa o el nombre.');
}
