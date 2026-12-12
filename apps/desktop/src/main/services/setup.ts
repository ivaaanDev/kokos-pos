// Configuración inicial. De Mostrador (services/setup.ts), reducido: si no hay usuarios, se crea el primer admin.
// La sucursal y la nube llegan en la F (ADR-013: la primera caja crea el negocio; las siguientes bajan todo de la nube).

import { randomUUID } from 'node:crypto';
import { count } from 'drizzle-orm';
import type { SetupStatus } from '@pos/contracts';
import type { Db } from '../db';
import { operators } from '../db/schema';
import { PosError } from '../errors';
import type { Audit } from './audit';
import { hashPassword } from './password';

const userCount = (db: Pick<Db, 'select'>): number => db.select({ n: count() }).from(operators).get()?.n ?? 0;

export const setupStatus = (db: Db): SetupStatus => ({ needsFirstAdmin: userCount(db) === 0 });

export async function createFirstAdmin(
  deps: { db: Db; audit: Audit; now?: () => number },
  input: { name: string; password: string },
): Promise<SetupStatus> {
  if (!setupStatus(deps.db).needsFirstAdmin) throw new PosError('CONFLICTO', 'Esta caja ya tiene usuarios.');

  const passwordHash = await hashPassword(input.password); // fuera de la transacción: es asíncrono
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  const id = randomUUID();

  deps.db.transaction((tx) => {
    // Otra vez dentro de la transacción: dos llamadas a la vez no crean dos «primeros» admins.
    if (userCount(tx) > 0) throw new PosError('CONFLICTO', 'Esta caja ya tiene usuarios.');
    tx.insert(operators).values({
      id,
      name: input.name.trim(),
      role: 'admin',
      passwordHash,
      permissions: [],
      // La eligió quien la va a usar: no es temporal.
      mustChangePassword: false,
      createdAt: at,
      updatedAt: at,
    }).run();
  });
  deps.audit({ action: 'negocio.primer_admin', operatorId: id, entity: 'operators', entityId: id, data: { nombre: input.name.trim() } });

  return setupStatus(deps.db);
}
