// El anticipo mínimo de un encargo (REGLAS-NEGOCIO, «Pagos»). Es un ajuste que cambia el admin; por debajo, la caja avisa y deja cobrar.

import { MIN_DEPOSIT_CENTS } from '@pos/core';
import type { Db } from '../db';
import { writeAudit } from './audit';
import type { Clock, Tx } from './auth';
import { getSetting, setSetting } from './settings';

export function getMinDeposit(db: Db | Tx): number {
  const saved = getSetting(db, 'min_deposit_cents');
  return saved !== null && /^\d{1,9}$/u.test(saved) ? Number(saved) : MIN_DEPOSIT_CENTS;
}

export function setMinDeposit(db: Db, cents: number, operatorId: string | null, now: Clock = Date.now): number {
  const at = new Date(now()).toISOString();
  return db.transaction((tx) => {
    const before = getMinDeposit(tx);
    if (cents === before) return cents;
    setSetting(tx, 'min_deposit_cents', String(cents), at);
    writeAudit(tx, { action: 'anticipo.minimo', operatorId, data: { minimo: cents, anterior: before } }, at);
    return cents;
  });
}
