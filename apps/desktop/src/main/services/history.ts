// Ventas: los pedidos y el dinero de un día, la búsqueda en todos los días y el detalle de uno. Solo lee: cancelar y reimprimir son
// de SaleService. La forma (por día, por folio y detalle) es de Mostrador (services/ventas.ts); las reglas, de Koko's:
//   - El dinero es de los pagos y reembolsos registrados ese día. Un anticipo del lunes cuenta el lunes, aunque el encargo sea
//     del sábado (REGLAS, «Pagos»). Va por día, no por caja: un corte que pasó de medianoche no suma lo mismo.
//   - Por eso la lista trae también los pedidos de otro día que se cobraron o se devolvieron ese día.
// El permiso (`venta.verDelDia`) lo exige el canal (handlers.ts).

import { and, asc, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import { dayRange, matchesOrder, paymentTotals } from '@pos/core';
import type { HistoryDay, HistoryOrder, HistorySearch, OrderDetail } from '@pos/contracts';
import type { Db } from '../db';
import { cashSessions, orderPrints, orders, payments } from '../db/schema';
import { PosError } from '../errors';
import { orderSummaries } from './order-summaries';
import { requireStation } from './station';

/** Cuántos pedidos responde una búsqueda. */
export const MAX_FOUND = 50;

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
      cash: Object.fromEntries(this.db.select({ id: payments.id, openedAt: cashSessions.openedAt, closedAt: cashSessions.closedAt })
        .from(payments).leftJoin(cashSessions, eq(cashSessions.id, payments.cashSessionId)).where(eq(payments.orderId, id)).all()
        .map(({ id: paymentId, openedAt, closedAt }) => [paymentId, openedAt === null ? null : { openedAt, closedAt }])),
    };
  }
}
