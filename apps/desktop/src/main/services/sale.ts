// La venta en la caja: el pedido en curso, guardarlo o cobrarlo, y su orden de cocina. Une OrderService con la impresora.
// El pedido en curso vive aquí, en memoria (ADR-004): si la ventana se cae o cambia el usuario, sigue. Si se cierra la
// app o se va la luz, se pierde (TRAMPAS).

import type { ChargedOrder, ChargeInput, OrderDraftInput, PaperStatus, SavedOrder, SaleState } from '@pos/contracts';
import { orderBalance, orderTotal, sumCents, type Order } from '@pos/core';
import type { Printer, PrintJob } from '../devices/printer';
import { PosError } from '../errors';
import type { Logger } from '../log';
import type { Audit } from './audit';
import { kitchenJob, newOrderJob, savedOrderJob } from './order-job';
import type { CreatedOrder, OrderInput, OrderService } from './orders';

export interface SaleDeps {
  readonly orders: Pick<OrderService, 'create' | 'get'>;
  readonly printer: Printer;
  readonly session: { current(): { readonly id: string } | null };
  readonly audit: Audit;
  readonly log: Pick<Logger, 'error'>;
}

export class SaleService {
  #draft: OrderDraftInput | null = null;
  #lastFolio: number | null = null;

  constructor(private readonly deps: SaleDeps) {}

  state(): SaleState {
    return { draft: this.#draft, lastFolio: this.#lastFolio };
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
    const cash = order.payments.filter((p) => p.method === 'cash' && payments.some(({ id }) => id === p.id));
    return {
      folio: order.folio,
      papers: isNew ? this.#print(order, (saved) => newOrderJob(saved, { printTicket })) : 'none',
      missingDepositCents,
      balanceCents: orderBalance(orderTotal(order.lines), order.payments).balanceCents,
      changeCents: cash.length > 0 ? sumCents(cash.map((p) => (p.receivedCents ?? p.amountCents) - p.amountCents)) : null,
    };
  }

  /** «Mandar a cocina»: la orden que nunca salió (un encargo, o una que se canceló). */
  sendKitchen(id: string): void {
    const order = this.#kitchenOrder(id);
    if (order.cancelledAt !== null) throw new PosError('CONFLICTO', `El pedido ${order.folio} está cancelado.`);
    if (this.deps.printer.kitchenState(id) === 'out') {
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
    if (!this.deps.printer.configured) throw new PosError('CONFLICTO', 'No hay impresora elegida en esta caja.');
    if (this.deps.printer.kitchenState(id) === 'pending') {
      throw new PosError('CONFLICTO', `La orden de cocina del pedido ${order.folio} está en espera. Revisa la impresora.`);
    }
    return order;
  }

  #printKitchen(order: Order, isReprint: boolean): void {
    this.#send(order, kitchenJob(order, { isReprint }));
    this.deps.audit({
      action: isReprint ? 'cocina.reimpresa' : 'cocina.mandada', operatorId: this.deps.session.current()?.id ?? null,
      entity: 'orders', entityId: order.id, data: { folio: order.folio },
    });
  }

  #create(input: OrderInput): CreatedOrder {
    const created = this.deps.orders.create(input);
    if (this.#draft?.id === created.order.id) this.#draft = null;
    this.#lastFolio = created.order.folio;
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

/** Una mesa abierta necesita su nombre para encontrarla después. */
function requireTable(input: OrderDraftInput): void {
  if (input.serviceType === 'dine_in' && !input.customerName?.trim()) throw new PosError('VALIDACION', 'Escribe la mesa o el nombre.');
}
