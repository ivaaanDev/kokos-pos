// La caja abierta de este equipo y sus cuentas. Lo usan OrderService (cada pago y reembolso se liga a ella) y CashService, sin
// que uno dependa del otro. Parte de corte.ts de Mostrador (`#openSession`, `#cutFor`).

import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { buildCashCut, withdrawalCheck, type CashCut } from '@pos/core';
import type { Db } from '../db';
import { cashMovements, cashSessions, operators, payments } from '../db/schema';
import { PosError } from '../errors';
import type { Tx } from './auth';
import { requireStation } from './station';

export type CashSession = typeof cashSessions.$inferSelect;

export const CASH_CLOSED_MESSAGE = 'La caja está cerrada. Ábrela para continuar.';

/** La caja abierta de este equipo, o null. */
export function openCash(db: Db | Tx): CashSession | null {
  const { deviceId } = requireStation(db);
  return db.select().from(cashSessions).where(and(eq(cashSessions.deviceId, deviceId), isNull(cashSessions.closedAt))).get() ?? null;
}

export function requireOpenCash(tx: Tx): CashSession {
  const session = openCash(tx);
  if (!session) throw new PosError('CONFLICTO', CASH_CLOSED_MESSAGE);
  return session;
}

/** Las cuentas de una caja, completas. Antes de responderlas pasan por `redactCashCut`. */
export function cutOf(db: Db | Tx, { id, openingCents }: Pick<CashSession, 'id' | 'openingCents'>): CashCut {
  return buildCashCut({
    openingCents,
    payments: db.select({ kind: payments.kind, method: payments.method, amountCents: sql<number>`sum(${payments.amountCents})` })
      .from(payments).where(eq(payments.cashSessionId, id)).groupBy(payments.kind, payments.method).all(),
    movements: db.select({
      id: cashMovements.id, type: cashMovements.type, kind: cashMovements.kind, amountCents: cashMovements.amountCents, reason: cashMovements.reason,
      operatorName: sql<string>`coalesce(${operators.name}, '')`, createdAt: cashMovements.createdAt,
    }).from(cashMovements).leftJoin(operators, eq(operators.id, cashMovements.operatorId))
      .where(eq(cashMovements.cashSessionId, id)).orderBy(asc(cashMovements.createdAt), asc(sql`${cashMovements}.rowid`)).all(),
  });
}

/** Lanza si de esa caja no puede salir tanto efectivo. Se llama dentro de la transacción que lo saca. */
export function requireCash(tx: Tx, session: CashSession, amountCents: number, canSeeExpected: boolean): void {
  const message = withdrawalCheck(cutOf(tx, session).expectedCents, amountCents, canSeeExpected);
  if (message !== null) throw new PosError('CONFLICTO', message);
}
