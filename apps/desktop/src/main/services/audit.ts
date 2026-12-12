// Bitácora de lo que pasa en la caja (sesiones, usuarios, sucursal). De Mostrador (services/audit.ts), sin outbox (F2).
// Es operación (ADR-013): cada registro lleva la sucursal y la caja donde ocurrió.
// Nunca lleva contraseñas ni hashes: quien llama solo pone nombres, roles, permisos y contadores.

import { randomUUID } from 'node:crypto';
import type { Db } from '../db';
import { auditLog } from '../db/schema';
import type { Logger } from '../log';
import type { Tx } from './auth';
import { requireStation } from './station';

export interface AuditEntry {
  readonly action: string;
  readonly operatorId?: string | null;
  readonly entity?: string;
  readonly entityId?: string;
  readonly data?: Record<string, unknown>;
}

export type Audit = (entry: AuditEntry) => void;

/** Registra dentro de una transacción ya abierta: o quedan el cambio y su registro, o ninguno. */
export function writeAudit(tx: Db | Tx, entry: AuditEntry, at: string): void {
  const { branchId, deviceId } = requireStation(tx);
  tx.insert(auditLog).values({
    id: randomUUID(),
    at,
    branchId,
    deviceId,
    operatorId: entry.operatorId ?? null,
    action: entry.action,
    entity: entry.entity ?? null,
    entityId: entry.entityId ?? null,
    data: entry.data ?? null,
  }).run();
}

/**
 * Registra después de un cambio ya confirmado. Si no se puede escribir, no lanza: el cambio sí se hizo y la ventana
 * no debe decir que falló. El registro completo queda en el log.
 */
export function createAudit(db: Db, log: Pick<Logger, 'error'>, now: () => number = Date.now): Audit {
  return (entry) => {
    const at = new Date(now()).toISOString();
    try {
      writeAudit(db, entry, at);
    } catch (err) {
      log.error('[bitácora] no se pudo guardar', JSON.stringify({ at, ...entry }), err);
    }
  };
}
