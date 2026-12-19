// Configuración de esta caja (clave → valor). De Mostrador (services/settings.ts), solo con las claves que se usan.

import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../db/schema';
import type { Tx } from './auth';

export type SettingKey =
  /** UUID de esta caja. Se crea una sola vez y no cambia nunca (station.ts). */
  | 'device_id'
  /** Sucursal de esta caja: id de una fila de `branches`. Sin ella, main solo atiende la configuración inicial. */
  | 'branch_id'
  /** La impresora de esta caja, con el nombre que le da Windows. */
  | 'printer_name'
  /** Carpeta de respaldos elegida. Sin ella se usa la de por omisión. */
  | 'backup_secondary_dir'
  /** Anticipo mínimo de un encargo, en centavos. Sin él, `MIN_DEPOSIT_CENTS`. */
  | 'min_deposit_cents'
  /** El último respaldo hecho, en JSON (backup.ts). */
  | 'backup_last';

export const getSetting = (db: Db | Tx, key: SettingKey): string | null =>
  db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get()?.value ?? null;

export function setSetting(db: Db | Tx, key: SettingKey, value: string, updatedAt: string): void {
  db.insert(settings).values({ key, value, updatedAt })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt } })
    .run();
}

export function deleteSetting(db: Db | Tx, key: SettingKey): void {
  db.delete(settings).where(eq(settings.key, key)).run();
}
