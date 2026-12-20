// Qué papeles de cada pedido se mandaron a la impresora y qué pasó con ellos (ADR-015). Solo lo usa PrintingService.
// Lo que esperaba en la caja y nunca se mandó no tiene fila: sigue como «nunca salió».

import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { orderPrints, orders } from '../db/schema';
import { describePapers } from '../devices/print-job';
import type { KitchenState, PrintJob } from '../devices/printer';
import type { Tx } from './auth';
import { requireStation } from './station';

export type PrintResolution = NonNullable<typeof orderPrints.$inferSelect['result']>;

/** Anota los papeles justo antes de mandarlos. Un trabajo que solo abre el cajón, o que no es de un pedido, no deja nada. */
export function recordSend(db: Db, { order, ticket, kitchen }: PrintJob, at: string): string[] {
  const papers = [...(ticket ? ['ticket' as const] : []), ...(kitchen ? ['kitchen' as const] : [])];
  if (!order || papers.length === 0) return [];
  const station = requireStation(db);
  const rows = papers.map((paper) => ({
    id: randomUUID(), orderId: order.id, ...station, paper, isReprint: order.isReprint,
    revision: order.revision ?? 0, isChange: paper === 'kitchen' && (order.isChange ?? false), sentAt: at,
  }));
  db.insert(orderPrints).values(rows).run();
  return rows.map((row) => row.id);
}

/** Solo toca los pendientes: un resultado ya anotado no cambia. */
export function resolvePrints(db: Db | Tx, ids: readonly string[], result: PrintResolution, at: string): void {
  if (ids.length === 0) return;
  db.update(orderPrints).set({ result, resolvedAt: at }).where(and(inArray(orderPrints.id, [...ids]), isNull(orderPrints.result))).run();
}

/** Los que se mandaron y no se sabe cómo acabaron: la app se cerró antes. `papers`, como en los avisos: «Pedido 5 (cocina)». */
export function pendingPrints(db: Db | Tx): { readonly ids: string[]; readonly papers: string[] } {
  const rows = db.select({ id: orderPrints.id, orderId: orderPrints.orderId, paper: orderPrints.paper, folio: orders.folio })
    .from(orderPrints).innerJoin(orders, eq(orderPrints.orderId, orders.id)).where(isNull(orderPrints.result)).orderBy(asc(orderPrints.sentAt)).all();
  return {
    ids: rows.map((row) => row.id),
    papers: [...new Set(rows.map((row) => row.orderId))].map((orderId) => {
      const own = rows.filter((row) => row.orderId === orderId);
      const has = (paper: 'ticket' | 'kitchen') => own.some((row) => row.paper === paper);
      return describePapers(`Pedido ${own[0]!.folio}`, { ticket: has('ticket'), kitchen: has('kitchen'), drawer: false });
    }),
  };
}

/**
 * Cocina conoce hasta la última orden completa que salió, más los cambios que le siguieron sin faltar ninguno. Si el pedido va
 * más adelante, `outdated`.
 *
 * `held`: los que siguen atorados en esta corrida, aunque ya se haya pedido cancelarlos.
 */
export function kitchenStateOf(db: Db, orderId: string, held: readonly string[]): KitchenState {
  const { id, result, revision, isChange } = orderPrints;
  const rows = db.select({ id, result, revision, isChange, current: orders.kitchenRevision })
    .from(orderPrints).innerJoin(orders, eq(orderPrints.orderId, orders.id))
    .where(and(eq(orderPrints.orderId, orderId), eq(orderPrints.paper, 'kitchen'))).all();
  if (rows.some((row) => row.result === null || held.includes(row.id))) return 'pending';
  const out = rows.filter((row) => row.result === 'printed' || row.result === 'unknown');
  const full = out.filter((row) => !row.isChange).map((row) => row.revision);
  if (full.length === 0) return 'never';
  let known = Math.max(...full);
  while (out.some((row) => row.isChange && row.revision === known + 1)) known += 1;
  return known < (rows[0]?.current ?? 0) ? 'outdated' : 'out';
}
