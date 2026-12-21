// Ventas: los pedidos y el dinero de un día, la búsqueda en todos los días y el detalle de uno. Solo lee: cancelar y reimprimir son
// de SaleService. La forma (por día, por folio y detalle) es de Mostrador (services/ventas.ts); las reglas, de Koko's:
//   - El dinero es de los pagos y reembolsos registrados ese día. Un anticipo del lunes cuenta el lunes, aunque el encargo sea
//     del sábado (REGLAS, «Pagos»). Va por día, no por caja: un corte que pasó de medianoche no suma lo mismo.
//   - Un pago corregido cuenta con su método de ahora. Si se corrigió después de su corte, el papel dice otra cosa y aquí se avisa.
//   - Por eso la lista trae también los pedidos de otro día que se cobraron o se devolvieron ese día.
// El permiso (`venta.verDelDia`) lo exige el canal (handlers.ts).

import { and, asc, desc, eq, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import { dayRange, matchesOrder, paymentTotals, type PaymentMethod } from '@pos/core';
import type { HistoryDay, HistoryOrder, HistorySearch, OrderDetail, PaymentCash } from '@pos/contracts';
import type { Db } from '../db';
import { cashSessions, operators, orderPrints, orders, paymentCorrections, payments } from '../db/schema';
import { PosError } from '../errors';
import type { Tx } from './auth';
import { orderSummaries } from './order-summaries';
import { requireStation } from './station';

/** Cuántos pedidos responde una búsqueda. */
export const MAX_FOUND = 50;

/**
 * El método con que un pago quedó en la foto de su corte: el que tenía antes de la primera corrección hecha ya cerrado, o el de
 * ahora. null si su caja sigue abierta o si es de antes de que hubiera cajas.
 */
const CUT_METHOD = sql<PaymentMethod | null>`CASE WHEN ${cashSessions.closedAt} IS NOT NULL THEN coalesce((
  SELECT c.from_method FROM payment_corrections c WHERE c.payment_id = ${payments.id} AND c.created_at >= ${cashSessions.closedAt} ORDER BY c.created_at, c.rowid LIMIT 1
), ${payments.method}) END`;

const NEWEST = [desc(orders.createdAt), desc(orders.folio)] as const;

export class HistoryService {
  constructor(
    private readonly db: Db,
    /** El mismo detalle de Comandas (SaleService.detail). */
    private readonly detail: (id: string) => OrderDetail,
  ) {}

  /** Un día de la pizzería: «2026-12-19». */
  day(date: string): HistoryDay {
    const range = dayRange(date);
    if (!range) throw new PosError('VALIDACION', 'Esa fecha no es válida.');
    const { deviceId } = requireStation(this.db);
    const thatDay = and(gte(payments.createdAt, range.from), lt(payments.createdAt, range.to));
    // En una transacción: la lista y el dinero son del mismo momento.
    return this.db.transaction((tx) => ({
      date,
      orders: orderSummaries(tx, or(
        and(eq(orders.deviceId, deviceId), eq(orders.businessDate, date)),
        inArray(orders.id, tx.select({ id: payments.orderId }).from(payments).where(thatDay)),
      ), NEWEST),
      ...paymentTotals(tx.select({ kind: payments.kind, method: payments.method, amountCents: sql<number>`sum(${payments.amountCents})` })
        .from(payments).where(thatDay).groupBy(payments.kind, payments.method).all()),
      correctedAfterCut: this.#cash(tx, and(thatDay, sql`EXISTS (SELECT 1 FROM payment_corrections c WHERE c.payment_id = ${payments.id})`))
        .filter(({ method, cutMethod }) => cutMethod !== null && cutMethod !== method).length,
    }));
  }

  /** Por nombre (sin acentos ni mayúsculas, que SQLite no sabe comparar) o por folio, en todos los días. */
  search(text: string): HistorySearch {
    const found = this.db.select({ id: orders.id, folio: orders.folio, customerName: orders.customerName }).from(orders).orderBy(...NEWEST).all()
      .filter((order) => matchesOrder(order, text));
    return {
      orders: found.length === 0 ? [] : orderSummaries(this.db, inArray(orders.id, found.slice(0, MAX_FOUND).map(({ id }) => id)), NEWEST),
      hasMore: found.length > MAX_FOUND,
    };
  }

  /** El pedido, con los papeles que se mandaron y en qué caja entró cada pago. */
  order(id: string): HistoryOrder {
    const { id: printId, paper, isReprint, isChange, sentAt, result } = orderPrints;
    return {
      ...this.detail(id),
      prints: this.db.select({ id: printId, paper, isReprint, isChange, sentAt, result }).from(orderPrints)
        .where(eq(orderPrints.orderId, id)).orderBy(asc(sentAt), asc(sql`rowid`)).all(),
      cash: Object.fromEntries(this.#cash(this.db, eq(payments.orderId, id))
        .map(({ id: paymentId, openedAt, closedAt, cutMethod }): [string, PaymentCash | null] => [paymentId, openedAt === null ? null : { openedAt, closedAt, cutMethod }])),
      corrections: this.db.select({
        id: paymentCorrections.id, paymentId: paymentCorrections.paymentId, from: paymentCorrections.fromMethod, to: paymentCorrections.toMethod,
        reason: paymentCorrections.reason, operatorName: sql<string>`coalesce(${operators.name}, '')`, createdAt: paymentCorrections.createdAt,
      }).from(paymentCorrections).innerJoin(payments, eq(payments.id, paymentCorrections.paymentId)).leftJoin(operators, eq(operators.id, paymentCorrections.operatorId))
        .where(eq(payments.orderId, id)).orderBy(asc(paymentCorrections.createdAt), asc(sql`${paymentCorrections}.rowid`)).all(),
    };
  }

  /** La caja de cada pago y cómo quedó en su corte. */
  #cash(db: Db | Tx, where: SQL | undefined) {
    return db.select({ id: payments.id, method: payments.method, openedAt: cashSessions.openedAt, closedAt: cashSessions.closedAt, cutMethod: CUT_METHOD })
      .from(payments).leftJoin(cashSessions, eq(cashSessions.id, payments.cashSessionId)).where(where).all();
  }
}
