// Bitácora de lo que pasa en la caja (sesiones, usuarios). Interfaz de Mostrador (services/audit.ts).
//
// Por ahora escribe en el log de la caja. En la D1 pasa a la tabla `audit_log` con `branch_id` y `device_id`
// (es operación, ADR-013) y sube por outbox: solo cambia `createLogAudit`, no quien la llama.
// Nunca lleva contraseñas ni hashes: quien llama solo pone nombres, roles, permisos y contadores.

import type { Logger } from '../log';

export interface AuditEntry {
  readonly action: string;
  readonly operatorId?: string | null;
  readonly entity?: string;
  readonly entityId?: string;
  readonly data?: Record<string, unknown>;
}

export type Audit = (entry: AuditEntry) => void;

export function createLogAudit(log: Pick<Logger, 'info'>, now: () => number = Date.now): Audit {
  return (entry) => {
    log.info('[bitácora]', JSON.stringify({ at: new Date(now()).toISOString(), ...entry }));
  };
}
