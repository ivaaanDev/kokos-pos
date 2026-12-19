// Respaldos automáticos: cuándo toca uno. De Mostrador (packages/core/src/backup.ts).

import { businessDate } from './dates';

/** Cuántos respaldos se conservan en cada carpeta. */
export const BACKUP_KEEP = 30;

/**
 * Toca un respaldo automático si todavía no hay uno del día de negocio de hoy (America/Mexico_City).
 * `lastAt` es la hora ISO del último respaldo, o `null` si nunca hubo.
 */
export function backupDue(lastAt: string | null, now: string): boolean {
  if (lastAt === null || Number.isNaN(Date.parse(lastAt))) return true;
  return businessDate(lastAt) !== businessDate(now);
}
