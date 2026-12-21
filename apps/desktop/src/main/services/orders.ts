// Pedidos: guardar uno con sus renglones, su envío y sus pagos, leerlo y sacar sus papeles (ADR-005).
// Las cuentas están en @pos/core (order.ts); aquí se revisa contra el catálogo y se escribe. REGLAS-NEGOCIO, «Pedido» y «Pagos»:
//   - Quien llama manda ids, cantidades, notas y lo que capturó el cajero en cada pago. Nunca precios, total ni cambio.
//   - Producto, modificadores y zona quedan congelados: cambiar el catálogo no cambia un pedido guardado.
//   - El folio se asigna dentro de la transacción, por caja y por día de la pizzería.
//   - El UUID del pedido y de cada pago vienen de quien llama: repetir la misma petición no duplica nada, y el mismo
//     UUID con otro contenido es CONFLICTO.
//   - Pedido, pagos y bitácora van en una sola transacción: queda todo o nada.
//   - Cobrar el saldo, entregar y cancelar también se pueden repetir: la misma petición no cobra ni devuelve dos veces.
//   - De un pago nunca se devuelve más que su monto.
//   - Corregir el método de un pago no mueve dinero ni cambia la foto de su corte, si ya se cerró (ADR-017).
//   - Cada pago y cada reembolso es de la caja abierta en que ocurre: con la caja cerrada, CONFLICTO.
//   - Editar: un renglón guardado conserva sus precios aunque cambie; lo nuevo entra con los de hoy.
// Los permisos (`comanda.crear`, `venta.cobrar`) los exige el canal IPC (handlers.ts). El de cancelar, y los
// de cobrar o devolver al editar, dependen de la petición y se revisan aquí.

import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, max, sql } from 'drizzle-orm';
import {
  businessDate,
  can,
  cancelPermission,
  checkPayment,
  DEFAULT_CUSTOMER,
  deliveryCharge,
  formatMXN,
  isBelowMinDeposit,
  isCorrectable,
  isSellable,
  kitchenDiff,
  orderBalance,
  orderStatus,
  orderTotal,
  priceItem,
  refundable,
  splitRefund,
  sumCents,
  type DeliveryLine,
  type KitchenItem,
  type Order,
  type OrderLine,
  type OrderModifier,
  type Payment,
  type PaymentMethod,
  type ProductLine,
  type Refundable,
  type ServiceType,
} from '@pos/core';
import type { CancelInput, CollectInput, CorrectMethodInput, CurrentOperator, OrderSummary, RefundInput, UpdateInput } from '@pos/contracts';
import type { Db } from '../db';
import { cashSessions, categories, deliveryZones, modifierGroups, modifiers, operators, orderItemModifiers, orderItems, orders, paymentCorrections, payments, products } from '../db/schema';
import type { TicketLine } from '../devices/escpos';
import { PosError } from '../errors';
import { writeAudit } from './audit';
import type { Clock, Tx } from './auth';
import { requireCash, requireOpenCash } from './cash-session';
import { getMinDeposit } from './deposit';
import { orderSummaries, PAID_CENTS, TOTAL_CENTS } from './order-summaries';
import { buildReceipt, type ReceiptOptions } from './receipt';
import { requireStation, type Station } from './station';

type Reader = Pick<Db, 'select'> | Tx;

export interface OrderItemInput {
  productId: string;
  quantity: number;
  /** En el orden en que se eligieron, sin repetir. */
  modifierIds: readonly string[];
  note?: string | undefined;
}

export interface PaymentInput {
  /** UUID que nace al abrir el cobro. */
  id: string;
  method: PaymentMethod;
  /** Lo que se abona al pedido, sin el cambio. */
  amountCents: number;
  /** Con cuánto pagó, solo en efectivo. */
  receivedCents?: number | undefined;
}

export interface OrderInput {
  id: string;
  serviceType: ServiceType;
  /** Cliente o «Mesa o nombre». Vacío = «Mostrador». */
  customerName?: string | undefined;
  /** Solo en domicilio, y ahí es obligatoria. */
  zoneId?: string | undefined;
  deliveryAddress?: string | undefined;
  note?: string | undefined;
  /** ISO. Con fecha y hora de entrega, el pedido es un encargo. */
  scheduledFor?: string | undefined;
  items: readonly OrderItemInput[];
  payments: readonly PaymentInput[];
  /** Quien cobra quiere dejarlo pagado: si los pagos no suman el total, CONFLICTO. */
  paysInFull?: boolean | undefined;
}

export interface CreatedOrder {
  readonly order: Order;
  /** false: ya estaba guardado y esta petición es un reintento. No se imprime otra vez. */
  readonly isNew: boolean;
  /** Un encargo con menos del anticipo mínimo: cuánto era (o el total, si es menor). Si no, null. */
  readonly missingDepositCents: number | null;
}

/** Lo que hizo una petición sobre un pedido guardado. `isNew` es false si ya estaba hecho: no se imprime otra vez. */
export interface ChangedOrder {
  readonly order: Order;
  readonly isNew: boolean;
}

/** Un pedido editado. `before`: como estaba. */
export interface EditedOrder extends ChangedOrder {
  readonly before: Order;
  /** Al editarlo quedó como encargo con menos del anticipo mínimo. */
  readonly missingDepositCents: number | null;
}

/** Qué pago se devuelve, cuánto y cómo. */
type AskedRefund = Refundable<Payment> & { readonly asked: RefundInput['refunds'][number] };

const clean = (text: string | undefined): string | null => text?.trim() || null;

const samePayment = (saved: Payment, asked: PaymentInput): boolean =>
  saved.kind === 'payment' && saved.method === asked.method && saved.amountCents === asked.amountCents && saved.receivedCents === (asked.receivedCents ?? null);

/** Los reembolsos que hizo la cancelación: llevan su misma hora. */
export const cancelRefunds = (order: Order): Payment[] => order.payments.filter((p) => p.kind === 'refund' && p.createdAt === order.cancelledAt);

/** ¿El pedido se canceló con esta misma petición? */
function isSameCancel(saved: Order, input: CancelInput): boolean {
  const key = (list: ReadonlyArray<readonly [string, string | undefined, string]>) => JSON.stringify([...list].sort(([a], [b]) => a.localeCompare(b)));
  return saved.cancelReason === clean(input.reason)
    && key(cancelRefunds(saved).map((p) => [p.id, p.refundOf, p.method])) === key(input.refunds.map((r) => [r.id, r.paymentId, r.method]));
}

type Content = Pick<OrderInput, 'serviceType' | 'customerName' | 'zoneId' | 'deliveryAddress' | 'note' | 'scheduledFor'>;

/** Lo que se captura de un pedido, para comparar lo pedido con lo guardado. */
const askedInfo = (input: Content): unknown[] => [
  input.serviceType, clean(input.customerName) ?? DEFAULT_CUSTOMER, input.zoneId ?? null, clean(input.deliveryAddress), clean(input.note),
  input.scheduledFor === undefined ? null : Date.parse(input.scheduledFor),
];
const savedInfo = (saved: Order): unknown[] => [
  saved.serviceType, saved.customerName, saved.lines.find((line) => line.kind === 'delivery')?.zoneId ?? null, saved.deliveryAddress, saved.note,
  saved.scheduledFor === null ? null : Date.parse(saved.scheduledFor),
];
const productLines = (order: Order): ProductLine[] => order.lines.filter((line) => line.kind === 'product');

/** ¿El pedido ya quedó como lo pide esta edición, con sus pagos y reembolsos? */
function isSameEdit(saved: Order, { order, payment, refund }: UpdateInput): boolean {
  const asked = [askedInfo(order), order.items.map((item) => [item.id, item.productId, item.quantity, clean(item.note), ...item.modifierIds])];
  const kept = [savedInfo(saved), productLines(saved).map((line) => [line.id, line.productId, line.quantity, line.note, ...line.modifiers.map((m) => m.modifierId)])];
  return JSON.stringify(asked) === JSON.stringify(kept)
    && (payment?.payments ?? []).every((p) => saved.payments.some((s) => s.id === p.id && samePayment(s, p)))
    && (refund?.refunds ?? []).every((r) => saved.payments.some((s) => s.id === r.id && s.kind === 'refund' && s.refundOf === r.paymentId && s.method === r.method));
}

const isSameTime = (asked: string | undefined, saved: string | null): boolean => asked !== undefined && saved !== null && Date.parse(asked) === Date.parse(saved);

/** Para la bitácora: «2 x Pizza grande». */
const describeItems = (items: readonly KitchenItem[]): string[] => items.map((item) => `${item.quantity} x ${item.name}`);

/** ¿El pedido guardado es el que pide esta petición? Compara solo lo que manda quien llama, no los precios congelados. */
function isSameRequest(saved: Order, input: OrderInput): boolean {
  const asked = {
    info: askedInfo(input),
    items: input.items.map((item) => [item.productId, item.quantity, clean(item.note), ...item.modifierIds]),
    payments: input.payments.map((p) => [p.id, p.method, p.amountCents, p.receivedCents ?? null]),
  };
  const kept: typeof asked = {
    info: savedInfo(saved),
    items: productLines(saved).map((line) => [line.productId, line.quantity, line.note, ...line.modifiers.map((m) => m.modifierId)]),
    // Solo los pagos con los que nació: uno cobrado después no es parte de esta petición.
    payments: saved.payments.filter((p) => p.createdAt === saved.createdAt).map((p) => [p.id, p.method, p.amountCents, p.receivedCents]),
  };
  return JSON.stringify(asked) === JSON.stringify(kept);
}

function missingDeposit(order: Order, minCents: number): number | null {
  const totalCents = orderTotal(order.lines);
  const { paidCents } = orderBalance(totalCents, order.payments);
  return isBelowMinDeposit({ scheduledFor: order.scheduledFor, totalCents, paidCents }, minCents) ? Math.min(minCents, totalCents) : null;
}

export class OrderService {
  constructor(
    private readonly db: Db,
    private readonly session: { current(): CurrentOperator | null },
    private readonly now: Clock = Date.now,
  ) {}

  /** Guarda un pedido nuevo con sus pagos (de 0 a n). Si esa misma petición ya está guardada, devuelve lo que hay. */
  create(input: OrderInput): CreatedOrder {
    const actor = this.#actor();
    const at = new Date(this.now()).toISOString();
    return this.db.transaction((tx) => {
      const saved = this.#find(tx, input.id);
      if (saved) {
        if (!isSameRequest(saved, input)) {
          throw new PosError('CONFLICTO', `Este pedido ya está guardado con el folio ${saved.folio}. Vacíalo para empezar otro.`);
        }
        return { order: saved, isNew: false, missingDepositCents: missingDeposit(saved, getMinDeposit(tx)) };
      }

      const station = requireStation(tx);
      const scheduledFor = this.#scheduledFor(input.scheduledFor);
      if (input.items.length === 0) throw new PosError('VALIDACION', 'El pedido está vacío.');
      const lines: OrderLine[] = input.items.map((item) => this.#productLine(tx, item));
      const delivery = this.#deliveryLine(tx, input, lines, station);
      if (delivery) lines.push(delivery);

      const day = businessDate(at);
      const last = tx.select({ folio: max(orders.folio) }).from(orders)
        .where(and(eq(orders.deviceId, station.deviceId), eq(orders.businessDate, day))).get()?.folio ?? 0;
      const order = tx.insert(orders).values({
        id: input.id,
        ...station,
        businessDate: day,
        folio: last + 1,
        serviceType: input.serviceType,
        customerName: clean(input.customerName) ?? DEFAULT_CUSTOMER,
        deliveryAddress: clean(input.deliveryAddress),
        note: clean(input.note),
        scheduledFor,
        operatorId: actor.id,
        createdAt: at,
        updatedAt: at,
      }).returning().get();
      lines.forEach((line, position) => this.#insertLine(tx, order.id, line, position, station));

      const totalCents = orderTotal(lines);
      // Antes de revisar cada pago: si el precio cambió, el mensaje trae el total nuevo y no «el pago no puede pasar de…».
      if (input.paysInFull && sumCents(input.payments.map((p) => p.amountCents)) !== totalCents) {
        throw new PosError('CONFLICTO', `El total cambió: ahora es ${formatMXN(totalCents)}. Revisa el pago.`);
      }
      // Sin dirección ni nota: la bitácora no guarda datos del cliente que no hacen falta.
      writeAudit(tx, {
        action: 'pedido.creado', operatorId: actor.id, entity: 'orders', entityId: order.id,
        data: {
          folio: order.folio, servicio: order.serviceType, renglones: input.items.length, total: totalCents,
          envio: delivery?.amountCents ?? null, encargoPara: scheduledFor,
        },
      }, at);
      this.#insertPayments(tx, order.id, totalCents, input.payments, actor, station, at);
      const created = this.#find(tx, order.id)!;
      const missingDepositCents = missingDeposit(created, getMinDeposit(tx));
      if (missingDepositCents !== null) {
        this.#auditMissingDeposit(tx, created, missingDepositCents, actor, at);
      }
      return { order: created, isNew: true, missingDepositCents };
    });
  }

  /** Cobra lo que resta de un pedido guardado, completo o en parte. */
  collect(input: Omit<CollectInput, 'printTicket'>): ChangedOrder {
    const actor = this.#actor();
    const at = new Date(this.now()).toISOString();
    return this.db.transaction((tx) => {
      const saved = this.#require(tx, input.id);
      const known = input.payments.map((asked) => ({ asked, kept: saved.payments.find((p) => p.id === asked.id) }));
      if (known.every(({ asked, kept }) => kept && samePayment(kept, asked))) return { order: saved, isNew: false };
      this.#notCancelled(saved);

      const { balanceCents } = orderBalance(orderTotal(saved.lines), saved.payments);
      const incomingCents = sumCents(input.payments.map((p) => p.amountCents));
      if (balanceCents <= 0) throw new PosError('CONFLICTO', `El pedido ${saved.folio} ya está pagado.`);
      if (input.paysInFull && incomingCents !== balanceCents) {
        throw new PosError('CONFLICTO', `Lo que resta cambió: ahora es ${formatMXN(balanceCents)}. Revisa el pago.`);
      }
      if (input.markDelivered && (saved.scheduledFor === null || incomingCents !== balanceCents)) {
        throw new PosError('VALIDACION', 'Solo un encargo pagado completo se marca como entregado.');
      }
      this.#insertPayments(tx, saved.id, balanceCents, input.payments, actor, requireStation(tx), at);
      tx.update(orders).set({ updatedAt: at }).where(eq(orders.id, saved.id)).run();
      if (input.markDelivered && saved.deliveredAt === null) this.#setDelivered(tx, saved, at, actor, at);
      return { order: this.#require(tx, saved.id), isNew: true };
    }, { behavior: 'immediate' });
  }

  /**
   * Guarda la edición de un pedido abierto y, en la misma transacción, cobra o devuelve. `version` es la que se abrió: si el
   * pedido cambió desde entonces, CONFLICTO.
   */
  update(input: UpdateInput): EditedOrder {
    const actor = this.#actor();
    const at = new Date(this.now()).toISOString();
    const { order: asked, payment, refund } = input;
    return this.db.transaction((tx) => {
      const { order: before, version } = this.#requireVersioned(tx, asked.id);
      if (isSameEdit(before, input)) return { before, order: before, isNew: false, missingDepositCents: null };
      this.#notCancelled(before);
      if (orderStatus(before) !== 'open') throw new PosError('CONFLICTO', `El pedido ${before.folio} ya está cerrado: no se puede editar.`);
      if (version !== input.version) throw new PosError('CONFLICTO', `El pedido ${before.folio} cambió mientras lo editabas. Descarta los cambios y ábrelo otra vez.`);
      if (payment && refund) throw new PosError('VALIDACION', 'No se puede cobrar y devolver a la vez.');
      if (payment && !can(actor, 'venta.cobrar')) throw new PosError('SIN_PERMISO', 'Tu usuario no tiene permiso para cobrar.');

      const station = requireStation(tx);
      const lines = this.#editedLines(tx, before, asked.items);
      const delivery = this.#deliveryLine(tx, asked, lines, station, before.lines.find((line) => line.kind === 'delivery'));
      const totalCents = orderTotal(delivery ? [...lines, delivery] : lines);
      const { paidCents, balanceCents } = orderBalance(totalCents, before.payments);
      const incomingCents = sumCents((payment?.payments ?? []).map((p) => p.amountCents));
      if (payment?.paysInFull && incomingCents !== balanceCents) {
        throw new PosError('CONFLICTO', `Lo que resta cambió: ahora es ${formatMXN(balanceCents)}. Revisa el pago.`);
      }
      if (asked.serviceType === 'dine_in' && clean(asked.customerName) === null && balanceCents > incomingCents) {
        throw new PosError('VALIDACION', 'Escribe la mesa o el nombre.');
      }
      if (payment?.markDelivered && (asked.scheduledFor === undefined || incomingCents !== balanceCents)) {
        throw new PosError('VALIDACION', 'Solo un encargo pagado completo se marca como entregado.');
      }
      const giveBack = this.#editRefunds(before, Math.max(0, -balanceCents), refund, actor);

      const changed = {
        serviceType: asked.serviceType,
        customerName: clean(asked.customerName) ?? DEFAULT_CUSTOMER,
        deliveryAddress: clean(asked.deliveryAddress),
        note: clean(asked.note),
        scheduledFor: isSameTime(asked.scheduledFor, before.scheduledFor) ? before.scheduledFor : this.#scheduledFor(asked.scheduledFor),
        lines: delivery ? [...lines, delivery] : lines,
      };
      const diff = kitchenDiff(before, changed);
      const { lines: newLines, ...info } = changed;
      tx.update(orders).set({ ...info, kitchenRevision: (before.kitchenRevision ?? 0) + (diff.isEmpty ? 0 : 1), updatedAt: at }).where(eq(orders.id, before.id)).run();
      this.#replaceLines(tx, before, newLines, station);
      if (JSON.stringify([askedInfo(asked), newLines]) !== JSON.stringify([savedInfo(before), before.lines])) {
        // De los datos del cliente solo se dice cuáles cambiaron.
        writeAudit(tx, {
          action: 'pedido.editado', operatorId: actor.id, entity: 'orders', entityId: before.id,
          data: {
            folio: before.folio, total: totalCents, anterior: orderTotal(before.lines),
            agregado: describeItems(diff.added), quitado: describeItems(diff.removed), datos: diff.info,
            ...(refund && giveBack.length > 0 ? { motivo: clean(refund.reason), devuelto: paidCents - totalCents } : {}),
          },
        }, at);
      }
      if (payment) this.#insertPayments(tx, before.id, balanceCents, payment.payments, actor, station, at);
      this.#insertRefunds(tx, before.id, giveBack, actor, station, at);
      if (payment?.markDelivered) this.#setDelivered(tx, before, at, actor, at);

      const order = this.#require(tx, before.id);
      const minCents = getMinDeposit(tx);
      const missingDepositCents = before.scheduledFor === null ? missingDeposit(order, minCents) : null;
      if (missingDepositCents !== null) this.#auditMissingDeposit(tx, order, missingDepositCents, actor, at);
      return { before, order, isNew: true, missingDepositCents };
    }, { behavior: 'immediate' });
  }

  /** Marca un encargo pagado como entregado, o lo deshace. Repetirlo no cambia nada. */
  setDelivered(id: string, delivered: boolean): ChangedOrder {
    const actor = this.#actor();
    const at = new Date(this.now()).toISOString();
    return this.db.transaction((tx) => {
      const saved = this.#require(tx, id);
      this.#notCancelled(saved);
      if (saved.scheduledFor === null) throw new PosError('VALIDACION', 'Solo un encargo se marca como entregado.');
      if ((saved.deliveredAt !== null) === delivered) return { order: saved, isNew: false };
      const { balanceCents } = orderBalance(orderTotal(saved.lines), saved.payments);
      if (delivered && balanceCents !== 0) throw new PosError('CONFLICTO', `Falta cobrar ${formatMXN(balanceCents)} antes de entregarlo.`);
      this.#setDelivered(tx, saved, delivered ? at : null, actor, at);
      return { order: this.#require(tx, id), isNew: true };
    }, { behavior: 'immediate' });
  }

  /** Cancela con motivo y devuelve todo lo pagado. Cuánto se devuelve de cada pago lo dice la base, no la petición. */
  cancel(input: CancelInput): ChangedOrder {
    const actor = this.#actor();
    const at = new Date(this.now()).toISOString();
    const reason = clean(input.reason);
    if (reason === null) throw new PosError('VALIDACION', 'Escribe el motivo.');
    return this.db.transaction((tx) => {
      const saved = this.#require(tx, input.id);
      if (saved.cancelledAt !== null && isSameCancel(saved, input)) return { order: saved, isNew: false };
      this.#notCancelled(saved);
      const totalCents = orderTotal(saved.lines);
      if (!can(actor, cancelPermission(totalCents, saved.payments))) {
        throw new PosError('SIN_PERMISO', 'Tu usuario no tiene permiso para cancelar este pedido.');
      }

      const pending = refundable(saved.payments);
      const asked = new Map(input.refunds.map((refund) => [refund.paymentId, refund]));
      if (asked.size !== input.refunds.length || asked.size !== pending.length || pending.some(({ payment }) => !asked.has(payment.id))) {
        throw new PosError('CONFLICTO', 'Los pagos de este pedido cambiaron. Revisa cómo se devuelve cada uno.');
      }
      const station = requireStation(tx);
      this.#insertRefunds(tx, saved.id, pending.map((part) => ({ ...part, asked: asked.get(part.payment.id)! })), actor, station, at);
      tx.update(orders).set({ cancelledAt: at, cancelReason: reason, updatedAt: at }).where(eq(orders.id, saved.id)).run();
      writeAudit(tx, {
        action: 'pedido.cancelado', operatorId: actor.id, entity: 'orders', entityId: saved.id,
        data: { folio: saved.folio, motivo: reason, total: totalCents, devuelto: sumCents(pending.map(({ cents }) => cents)) },
      }, at);
      return { order: this.#require(tx, saved.id), isNew: true };
    }, { behavior: 'immediate' });
  }

  /**
   * Corrige el método con que se registró un pago. El importe, la hora, quién cobró y su caja no cambian. Si su caja sigue
   * abierta, cambia lo esperado; si ya se cortó, la foto queda como estaba. No pide caja abierta: no entra ni sale dinero.
   */
  correctMethod(input: CorrectMethodInput): ChangedOrder {
    const actor = this.#actor();
    const at = new Date(this.now()).toISOString();
    const { id, paymentId, from, method } = input;
    const reason = clean(input.reason);
    if (reason === null) throw new PosError('VALIDACION', 'Escribe el motivo.');
    if (method === from) throw new PosError('VALIDACION', 'Elige un método distinto al que tiene.');
    return this.db.transaction((tx) => {
      const row = tx.select().from(payments).where(eq(payments.id, paymentId)).get();
      if (!row) throw new PosError('NO_ENCONTRADO', 'Ese pago ya no existe.');
      const order = this.#require(tx, row.orderId);
      const done = tx.select().from(paymentCorrections).where(eq(paymentCorrections.id, id)).get();
      if (done) {
        const isSame = done.paymentId === paymentId && done.fromMethod === from && done.toMethod === method && done.reason === reason;
        if (!isSame) throw new PosError('CONFLICTO', 'Esa corrección ya está registrada con otros datos.');
        return { order, isNew: false };
      }
      if (row.kind === 'refund') throw new PosError('CONFLICTO', 'Un reembolso no se puede corregir.');
      if (!isCorrectable(row, order.payments)) throw new PosError('CONFLICTO', 'Ese pago ya tiene un reembolso: no se puede corregir.');
      if (row.method !== from) throw new PosError('CONFLICTO', 'Ese pago ya se corrigió. Revísalo otra vez.');

      const session = row.cashSessionId === null ? null : tx.select().from(cashSessions).where(eq(cashSessions.id, row.cashSessionId)).get() ?? null;
      const isOpen = session !== null && session.closedAt === null;
      // Deja de ser efectivo: lo esperado baja, y no puede quedar en menos de $0.00.
      if (isOpen && from === 'cash') requireCash(tx, session, row.amountCents, can(actor, 'caja.verEsperado'));

      tx.insert(paymentCorrections).values({
        id, paymentId, ...requireStation(tx), fromMethod: from, toMethod: method, fromReceivedCents: row.receivedCents, reason, operatorId: actor.id, createdAt: at,
      }).run();
      tx.update(payments).set({ method, receivedCents: null }).where(eq(payments.id, paymentId)).run();
      tx.update(orders).set({ updatedAt: at }).where(eq(orders.id, order.id)).run();
      writeAudit(tx, {
        action: 'pago.metodoCorregido', operatorId: actor.id, entity: 'payments', entityId: paymentId,
        data: { folio: order.folio, monto: row.amountCents, de: from, a: method, recibido: row.receivedCents, motivo: reason, corte: session === null ? null : isOpen ? 'abierto' : 'cerrado' },
      }, at);
      return { order: this.#require(tx, order.id), isNew: true };
    }, { behavior: 'immediate' });
  }

  get(id: string): Order {
    // En una transacción: renglones y pagos son del mismo momento.
    return this.db.transaction((tx) => this.#require(tx, id));
  }

  /** El pedido y su versión, del mismo momento: la pide `update`. */
  getVersioned(id: string): { readonly order: Order; readonly version: string } {
    return this.db.transaction((tx) => this.#requireVersioned(tx, id));
  }

  /**
   * Los pedidos abiertos, del más viejo al más nuevo: con saldo, o encargos sin entregar. Es la misma regla de `orderStatus`
   * (@pos/core), dicha en SQL para no leer todos los pedidos.
   */
  listOpen(): Array<Omit<OrderSummary, 'kitchen'>> {
    const isOpen = and(isNull(orders.cancelledAt), sql`((${orders.scheduledFor} IS NOT NULL AND ${orders.deliveredAt} IS NULL) OR ${TOTAL_CENTS} <> ${PAID_CENTS})`);
    return orderSummaries(this.db, isOpen, [asc(orders.createdAt), asc(orders.folio)]).map(({ deliveredAt: _deliveredAt, cancelledAt: _cancelledAt, ...row }) => row);
  }

  /** Nombre de quien tomó la orden y de quien registró cada pago. */
  operatorNames(order: Order): Record<string, string> {
    const ids = [...new Set([order.operatorId, ...order.payments.map((p) => p.operatorId)])];
    return Object.fromEntries(this.db.select({ id: operators.id, name: operators.name }).from(operators).where(inArray(operators.id, ids)).all().map((o) => [o.id, o.name]));
  }

  /** El papel de un pedido, siempre desde la base. La venta original y cualquier reimpresión pasan por aquí. */
  receipt(id: string, options: ReceiptOptions): TicketLine[] {
    return buildReceipt(this.get(id), options);
  }

  // ---------------------------------------------------------------- privados: escribir

  #actor(): CurrentOperator {
    const actor = this.session.current();
    if (!actor) throw new PosError('SIN_SESION', 'Inicia sesión para continuar.');
    return actor;
  }

  #notCancelled(order: Order): void {
    if (order.cancelledAt !== null) throw new PosError('CONFLICTO', `El pedido ${order.folio} ya está cancelado.`);
  }

  #setDelivered(tx: Tx, order: Order, deliveredAt: string | null, actor: CurrentOperator, at: string): void {
    tx.update(orders).set({ deliveredAt, updatedAt: at }).where(eq(orders.id, order.id)).run();
    writeAudit(tx, {
      action: deliveredAt === null ? 'encargo.entregaDeshecha' : 'encargo.entregado', operatorId: actor.id, entity: 'orders', entityId: order.id, data: { folio: order.folio },
    }, at);
  }

  #auditMissingDeposit(tx: Tx, order: Order, minimo: number, actor: CurrentOperator, at: string): void {
    writeAudit(tx, {
      action: 'anticipo.menosDelMinimo', operatorId: actor.id, entity: 'orders', entityId: order.id,
      data: { folio: order.folio, minimo, pagado: orderBalance(orderTotal(order.lines), order.payments).paidCents },
    }, at);
  }

  /** Qué se devuelve al bajar el total, del último pago hacia atrás, y cómo. La petición debe traer justo esos pagos. */
  #editRefunds(
    before: Order, cents: number, refund: RefundInput | null, actor: CurrentOperator,
  ): AskedRefund[] {
    if (cents === 0) {
      if (refund) throw new PosError('CONFLICTO', 'Ya no hay nada que devolver. Revisa el pedido.');
      return [];
    }
    if (!can(actor, cancelPermission(orderTotal(before.lines), before.payments))) {
      throw new PosError('SIN_PERMISO', 'Tu usuario no tiene permiso para devolver un pago.');
    }
    if (!refund) throw new PosError('CONFLICTO', `Hay que devolver ${formatMXN(cents)}. Revisa el pedido.`);
    if (clean(refund.reason) === null) throw new PosError('VALIDACION', 'Escribe el motivo.');
    const parts = splitRefund(before.payments, cents);
    const asked = new Map(refund.refunds.map((r) => [r.paymentId, r]));
    if (asked.size !== refund.refunds.length || asked.size !== parts.length || parts.some((part) => !asked.has(part.payment.id))) {
      throw new PosError('CONFLICTO', `Lo que se devuelve cambió: ahora son ${formatMXN(cents)}. Revisa cómo se devuelve.`);
    }
    return parts.map((part) => ({ ...part, asked: asked.get(part.payment.id)! }));
  }

  /** Los renglones de la edición, en su orden. Los que ya estaban conservan su id y sus precios. */
  #editedLines(tx: Reader, before: Order, items: UpdateInput['order']['items']): ProductLine[] {
    if (items.length === 0) throw new PosError('VALIDACION', 'El pedido no puede quedar vacío. Para quitar todo, cancélalo.');
    if (new Set(items.map((item) => item.id)).size !== items.length) throw new PosError('VALIDACION', 'Hay un renglón repetido.');
    const saved = new Map(productLines(before).map((line) => [line.id, line]));
    return items.map((item) => {
      const line = saved.get(item.id);
      if (line) return this.#keptLine(tx, line, item);
      if (tx.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.id, item.id)).get()) throw new PosError('CONFLICTO', 'Ese renglón es de otro pedido.');
      return { ...this.#productLine(tx, item), id: item.id };
    });
  }

  /** Un renglón guardado, quizá con otra cantidad, nota u opciones. Solo una opción nueva se busca en el catálogo. */
  #keptLine(tx: Reader, line: ProductLine, item: OrderItemInput): ProductLine {
    if (item.productId !== line.productId) throw new PosError('VALIDACION', 'Un renglón guardado no cambia de producto.');
    const note = clean(item.note);
    const kept = line.modifiers.map((m) => m.modifierId);
    if (JSON.stringify(kept) === JSON.stringify(item.modifierIds)) {
      if (item.quantity === line.quantity) return { ...line, note };
    } else this.#noRepeats(line.name, item.modifierIds);
    this.#quantity(item.quantity);
    const chosen = item.modifierIds.map((id) => line.modifiers.find((m) => m.modifierId === id) ?? this.#modifier(tx, id, line));
    const { modifiers: priced, amountCents } = priceItem({ ...line, priceCents: line.unitPriceCents }, chosen, item.quantity);
    return { ...line, quantity: item.quantity, modifiers: priced, amountCents, note };
  }

  #replaceLines(tx: Tx, before: Order, lines: readonly OrderLine[], station: Station): void {
    if (JSON.stringify(lines) === JSON.stringify(before.lines)) return;
    const old = before.lines.map((line) => line.id);
    tx.delete(orderItemModifiers).where(inArray(orderItemModifiers.itemId, old)).run();
    tx.delete(orderItems).where(eq(orderItems.orderId, before.id)).run();
    lines.forEach((line, position) => this.#insertLine(tx, before.id, line, position, station));
  }

  #scheduledFor(value: string | undefined): string | null {
    if (value === undefined) return null;
    const time = Date.parse(value);
    if (Number.isNaN(time)) throw new PosError('VALIDACION', 'La fecha de entrega no es válida.');
    if (time <= this.now()) throw new PosError('VALIDACION', 'La fecha de entrega ya pasó.');
    return new Date(time).toISOString();
  }

  #quantity(value: number): void {
    if (!Number.isSafeInteger(value) || value < 1) throw new PosError('VALIDACION', 'La cantidad debe ser de 1 o más.');
  }

  #noRepeats(name: string, modifierIds: readonly string[]): void {
    if (new Set(modifierIds).size !== modifierIds.length) throw new PosError('VALIDACION', `«${name}» tiene una opción repetida.`);
  }

  /** Una opción del catálogo de hoy, para ese producto. */
  #modifier(tx: Reader, id: string, { productId, name }: { readonly productId: string; readonly name: string }): OrderModifier {
    const row = tx.select({ modifier: modifiers, group: modifierGroups }).from(modifiers)
      .innerJoin(modifierGroups, eq(modifiers.groupId, modifierGroups.id)).where(eq(modifiers.id, id)).get();
    if (!row) throw new PosError('NO_ENCONTRADO', 'Esa opción no existe.');
    const { modifier, group } = row;
    const categoryId = tx.select({ categoryId: products.categoryId }).from(products).where(eq(products.id, productId)).get()?.categoryId;
    if (group.categoryId !== categoryId) throw new PosError('VALIDACION', `«${modifier.name}» no aplica a «${name}».`);
    if (!modifier.active || !group.active) throw new PosError('CONFLICTO', `«${modifier.name}» está desactivado.`);
    return { modifierId: modifier.id, name: modifier.name, isSpecialty: group.isSpecialty, priceCents: modifier.priceCents };
  }

  #productLine(tx: Reader, item: OrderItemInput): ProductLine {
    this.#quantity(item.quantity);
    const found = tx.select({ product: products, category: categories }).from(products)
      .innerJoin(categories, eq(products.categoryId, categories.id)).where(eq(products.id, item.productId)).get();
    if (!found) throw new PosError('NO_ENCONTRADO', 'Ese producto no existe.');
    const { product, category } = found;
    if (!isSellable(product, category)) throw new PosError('CONFLICTO', `«${product.name}» está desactivado.`);

    this.#noRepeats(product.name, item.modifierIds);
    const chosen = item.modifierIds.map((id) => this.#modifier(tx, id, { productId: product.id, name: product.name }));
    const priced = priceItem(product, chosen, item.quantity);
    return {
      kind: 'product',
      id: randomUUID(),
      productId: product.id,
      name: product.name,
      quantity: item.quantity,
      unitPriceCents: product.priceCents,
      chargesDelivery: product.chargesDelivery,
      freeSpecialties: product.freeSpecialties,
      extraSpecialtyPriceCents: product.extraSpecialtyPriceCents,
      modifiers: priced.modifiers,
      amountCents: priced.amountCents,
      note: clean(item.note),
    };
  }

  /**
   * El renglón de envío, solo en domicilio. La zona es de esta sucursal: la de otra, para esta caja, no existe. `kept` es el que
   * ya tenía: si la zona es la misma, conserva su costo aunque hoy cueste otra cosa o esté desactivada.
   */
  #deliveryLine(tx: Reader, input: Content, lines: readonly OrderLine[], { branchId }: Station, kept?: DeliveryLine): DeliveryLine | null {
    if (input.serviceType !== 'delivery') {
      if (input.zoneId !== undefined || clean(input.deliveryAddress)) throw new PosError('VALIDACION', 'Solo un pedido a domicilio lleva zona y dirección.');
      return null;
    }
    if (input.zoneId === undefined) throw new PosError('VALIDACION', 'Elige la zona de envío.');
    const items = lines.filter((line) => line.kind === 'product');
    if (kept?.zoneId === input.zoneId) return { ...kept, ...deliveryCharge({ costCents: kept.unitPriceCents, chargeMode: kept.chargeMode }, items) };
    const zone = tx.select().from(deliveryZones).where(and(eq(deliveryZones.id, input.zoneId), eq(deliveryZones.branchId, branchId))).get();
    if (!zone) throw new PosError('NO_ENCONTRADO', 'Esa zona no existe.');
    if (!zone.active) throw new PosError('CONFLICTO', `La zona «${zone.name}» está desactivada.`);
    return {
      kind: 'delivery',
      id: randomUUID(),
      zoneId: zone.id,
      name: zone.name,
      chargeMode: zone.chargeMode,
      unitPriceCents: zone.costCents,
      ...deliveryCharge(zone, items),
    };
  }

  #insertLine(tx: Tx, orderId: string, line: OrderLine, position: number, station: Station): void {
    if (line.kind === 'delivery') {
      tx.insert(orderItems).values({ ...line, ...station, orderId, position }).run();
      return;
    }
    const { modifiers: chosen, ...values } = line;
    tx.insert(orderItems).values({ ...values, ...station, orderId, position }).run();
    chosen.forEach((modifier, index) => {
      tx.insert(orderItemModifiers).values({ id: randomUUID(), itemId: line.id, ...station, position: index, ...modifier }).run();
    });
  }

  #insertPayments(tx: Tx, orderId: string, totalCents: number, list: readonly PaymentInput[], actor: CurrentOperator, station: Station, at: string): void {
    if (list.length === 0) return;
    const { id: cashSessionId } = requireOpenCash(tx);
    let balanceCents = totalCents;
    for (const payment of list) {
      const check = checkPayment(balanceCents, payment);
      if (!check.ok) throw new PosError('VALIDACION', check.message);
      if (tx.select({ id: payments.id }).from(payments).where(eq(payments.id, payment.id)).get()) {
        throw new PosError('CONFLICTO', 'Ese pago ya está registrado.');
      }
      const { id, method, amountCents } = payment;
      tx.insert(payments).values({
        id, orderId, ...station, cashSessionId, kind: 'payment', method, amountCents, receivedCents: payment.receivedCents ?? null,
        operatorId: actor.id, createdAt: at,
      }).run();
      writeAudit(tx, {
        action: 'pago.registrado', operatorId: actor.id, entity: 'payments', entityId: id,
        data: { pedido: orderId, metodo: method, monto: amountCents, cambio: check.changeCents },
      }, at);
      balanceCents -= amountCents;
    }
  }

  /** Devuelve varios pagos desde la caja abierta. El efectivo se revisa junto: o alcanza para todos, o no se devuelve ninguno. */
  #insertRefunds(tx: Tx, orderId: string, list: readonly AskedRefund[], actor: CurrentOperator, station: Station, at: string): void {
    if (list.length === 0) return;
    const session = requireOpenCash(tx);
    const cashCents = sumCents(list.filter(({ asked }) => asked.method === 'cash').map(({ cents }) => cents));
    if (cashCents > 0) requireCash(tx, session, cashCents, can(actor, 'caja.verEsperado'));
    for (const { payment, cents, asked } of list) this.#insertRefund(tx, orderId, payment.id, asked, cents, session.id, actor, station, at);
  }

  /** Devuelve `amountCents` de un pago, por su método o en efectivo. El tope se lee de la base en esta misma transacción. */
  #insertRefund(
    tx: Tx, orderId: string, paymentId: string, { id, method }: { readonly id: string; readonly method: PaymentMethod },
    amountCents: number, cashSessionId: string, actor: CurrentOperator, station: Station, at: string,
  ): void {
    const source = refundable(this.#payments(tx, orderId)).find(({ payment }) => payment.id === paymentId);
    if (!source || amountCents > source.cents) throw new PosError('CONFLICTO', 'Ese pago ya se devolvió.');
    if (method !== source.payment.method && method !== 'cash') throw new PosError('VALIDACION', 'Un pago se devuelve por su mismo método o en efectivo.');
    if (tx.select({ id: payments.id }).from(payments).where(eq(payments.id, id)).get()) throw new PosError('CONFLICTO', 'Ese reembolso ya está registrado.');
    tx.insert(payments).values({
      id, orderId, ...station, cashSessionId, kind: 'refund', method, amountCents, refundOf: paymentId, operatorId: actor.id, createdAt: at,
    }).run();
    writeAudit(tx, {
      action: 'pago.reembolsado', operatorId: actor.id, entity: 'payments', entityId: id,
      data: { pedido: orderId, pago: paymentId, metodo: method, monto: amountCents },
    }, at);
  }

  // ---------------------------------------------------------------- privados: leer

  #require(tx: Reader, id: string): Order {
    const order = this.#find(tx, id);
    if (!order) throw new PosError('NO_ENCONTRADO', 'Ese pedido no existe.');
    return order;
  }

  #requireVersioned(tx: Reader, id: string): { readonly order: Order; readonly version: string } {
    const order = this.#require(tx, id);
    return { order, version: tx.select({ updatedAt: orders.updatedAt }).from(orders).where(eq(orders.id, id)).get()!.updatedAt };
  }

  #find(tx: Reader, id: string): Order | null {
    const row = tx.select().from(orders).where(eq(orders.id, id)).get();
    if (!row) return null;
    const { updatedAt: _updatedAt, ...order } = row;
    return {
      ...order,
      lines: tx.select().from(orderItems).where(eq(orderItems.orderId, id)).orderBy(asc(orderItems.position)).all()
        .map((item) => this.#toLine(tx, item)),
      payments: this.#payments(tx, id),
    };
  }

  #payments(tx: Reader, orderId: string): Payment[] {
    // Los pagos de un mismo cobro tienen la misma hora: rowid conserva el orden en que se capturaron.
    return tx.select().from(payments).where(eq(payments.orderId, orderId)).orderBy(asc(payments.createdAt), asc(sql`rowid`)).all()
      .map((p): Payment => ({
        id: p.id, kind: p.kind, method: p.method, amountCents: p.amountCents, receivedCents: p.receivedCents,
        ...(p.refundOf === null ? {} : { refundOf: p.refundOf }), createdAt: p.createdAt, operatorId: p.operatorId,
      }));
  }

  #toLine(tx: Reader, item: typeof orderItems.$inferSelect): OrderLine {
    const { id, name, quantity, unitPriceCents, amountCents } = item;
    if (item.kind === 'delivery') {
      // El CHECK de la tabla garantiza lo que cada tipo de renglón lleva.
      return { kind: 'delivery', id, zoneId: item.zoneId!, name, chargeMode: item.chargeMode!, quantity, unitPriceCents, amountCents };
    }
    return {
      kind: 'product',
      id,
      productId: item.productId!,
      name,
      quantity,
      unitPriceCents,
      chargesDelivery: item.chargesDelivery!,
      freeSpecialties: item.freeSpecialties!,
      extraSpecialtyPriceCents: item.extraSpecialtyPriceCents!,
      modifiers: tx.select({
        modifierId: orderItemModifiers.modifierId,
        name: orderItemModifiers.name,
        isSpecialty: orderItemModifiers.isSpecialty,
        priceCents: orderItemModifiers.priceCents,
      }).from(orderItemModifiers).where(eq(orderItemModifiers.itemId, id)).orderBy(asc(orderItemModifiers.position)).all(),
      amountCents,
      note: item.note,
    };
  }
}
