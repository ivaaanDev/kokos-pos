// Identidad de esta caja: qué caja es (`device_id`) y de qué sucursal (`branch_id`), ADR-012.
// Toda la operación (bitácora, ventas, cortes) lleva las dos. Nunca vienen de la ventana: se leen aquí.

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { BranchSummary } from '@pos/contracts';
import type { Db } from '../db';
import { branches } from '../db/schema';
import { PosError } from '../errors';
import type { Tx } from './auth';
import { getSetting, setSetting } from './settings';

export const NO_BRANCH_MESSAGE = 'La caja no tiene sucursal.';

export interface Station {
  readonly branchId: string;
  readonly deviceId: string;
}

/** Se llama al arrancar. Crea el `device_id` solo si falta: es el mismo mientras exista la base. */
export function ensureDeviceId(db: Db, now: () => number = Date.now): string {
  return db.transaction((tx) => {
    const existing = getSetting(tx, 'device_id');
    if (existing) return existing;
    const id = randomUUID();
    setSetting(tx, 'device_id', id, new Date(now()).toISOString());
    return id;
  });
}

/** La sucursal de esta caja, o null si todavía no tiene. */
export function currentBranch(db: Db | Tx): BranchSummary | null {
  const id = getSetting(db, 'branch_id');
  if (!id) return null;
  return db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.id, id)).get() ?? null;
}

/** Los dos ids que lleva cada registro de operación. Falla si la caja no tiene sucursal. */
export function requireStation(db: Db | Tx): Station {
  const branch = currentBranch(db);
  if (!branch) throw new PosError('CONFLICTO', NO_BRANCH_MESSAGE);
  const deviceId = getSetting(db, 'device_id');
  if (!deviceId) throw new Error('Falta device_id: ensureDeviceId() debe correr al arrancar.');
  return { branchId: branch.id, deviceId };
}
