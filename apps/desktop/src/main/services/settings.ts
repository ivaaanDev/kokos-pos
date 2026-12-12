// Configuración de esta caja (clave → valor). De Mostrador (services/settings.ts), solo con las claves de la D1a.

import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../db/schema';
import type { Tx } from './auth';

export type SettingKey =
  /** UUID de esta caja. Se crea una sola vez y no cambia nunca (station.ts). */
  | 'device_id'
  /** Sucursal de esta caja: id de una fila de `branches`. Sin ella, main solo atiende la configuración inicial. */
  | 'branch_id';

export const getSetting = (db: Db | Tx, key: SettingKey): string | null =>
  db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get()?.value ?? null;

export function setSetting(db: Db | Tx, key: SettingKey, value: string, updatedAt: string): void {
  db.insert(settings).values({ key, value, updatedAt })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt } })
    .run();
}
