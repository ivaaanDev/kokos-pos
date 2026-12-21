// El renglón de un pedido en una lista, con su total y lo pagado. Lo usan Comandas (OrderService.listOpen) y Ventas
// (HistoryService): el mismo SELECT, para que las dos digan lo mismo.

import { sql, type SQL } from 'drizzle-orm';
import { orderBalance, paymentStatus } from '@pos/core';
import type { HistoryEntry } from '@pos/contracts';
import type { Db } from '../db';
import { orders } from '../db/schema';
import type { Tx } from './auth';

// `orders.id` va literal: en un SELECT de una sola tabla, drizzle escribe las columnas sin su tabla y `id` sería la del subselect.
export const TOTAL_CENTS = sql<number>`(SELECT coalesce(sum(i.amount_cents), 0) FROM order_items i WHERE i.order_id = orders.id)`;
/** Pagos menos reembolsos. */
export const PAID_CENTS = sql<number>`(SELECT coalesce(sum(CASE p.kind WHEN 'refund' THEN -p.amount_cents ELSE p.amount_cents END), 0) FROM payments p WHERE p.order_id = orders.id)`;

export function orderSummaries(db: Db | Tx, where: SQL | undefined, order: readonly SQL[]): HistoryEntry[] {
  return db.select({
    id: orders.id,
    folio: orders.folio,
    businessDate: orders.businessDate,
    createdAt: orders.createdAt,
    customerName: orders.customerName,
    serviceType: orders.serviceType,
    scheduledFor: orders.scheduledFor,
    deliveredAt: orders.deliveredAt,
    cancelledAt: orders.cancelledAt,
    zoneName: sql<string | null>`(SELECT i.name FROM order_items i WHERE i.order_id = orders.id AND i.kind = 'delivery')`,
    totalCents: TOTAL_CENTS,
    paidCents: PAID_CENTS,
  }).from(orders).where(where).orderBy(...order).all()
    .map(({ paidCents, ...row }) => {
      const net = [{ kind: 'payment' as const, amountCents: paidCents }];
      return { ...row, balanceCents: orderBalance(row.totalCents, net).balanceCents, paymentStatus: paymentStatus(row.totalCents, net) };
    });
}
