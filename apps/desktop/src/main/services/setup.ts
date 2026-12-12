// Configuración inicial. De Mostrador (services/setup.ts), en dos pasos independientes: la sucursal de esta caja y el
// primer admin. Cada uno se pide solo si falta. Una caja puede tener usuarios y no tener sucursal: pasa con una base de
// la A3 y volverá a pasar en la F3 y la G4, cuando una caja nueva baje los usuarios de la nube y haya que elegir la suya.

import { randomUUID } from 'node:crypto';
import { count } from 'drizzle-orm';
import { normalizeText } from '@pos/core';
import type { SetupStatus } from '@pos/contracts';
import type { Db } from '../db';
import { branches, operators } from '../db/schema';
import { PosError } from '../errors';
import { writeAudit, type Audit } from './audit';
import { hashPassword } from './password';
import { setSetting } from './settings';
import { currentBranch, requireStation } from './station';

const userCount = (db: Pick<Db, 'select'>): number => db.select({ n: count() }).from(operators).get()?.n ?? 0;

export const setupStatus = (db: Db): SetupStatus => ({ needsFirstAdmin: userCount(db) === 0, branch: currentBranch(db) });

/** Crea la sucursal y la deja como la de esta caja, con su registro en la bitácora: todo o nada. Solo si no tiene. */
export function createBranch(deps: { db: Db; now?: () => number }, input: { name: string }): SetupStatus {
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  const name = input.name.trim();
  deps.db.transaction((tx) => {
    const current = currentBranch(tx);
    if (current) throw new PosError('CONFLICTO', `Esta caja ya es de la sucursal «${current.name}».`);
    const id = randomUUID();
    tx.insert(branches).values({ id, name, nameKey: normalizeText(name), createdAt: at, updatedAt: at }).run();
    setSetting(tx, 'branch_id', id, at);
    // Después de fijar `branch_id`: el registro ya es de esta sucursal.
    writeAudit(tx, { action: 'sucursal.creada', entity: 'branches', entityId: id, data: { nombre: name } }, at);
  });
  return setupStatus(deps.db);
}

export async function createFirstAdmin(
  deps: { db: Db; audit: Audit; now?: () => number },
  input: { name: string; password: string },
): Promise<SetupStatus> {
  if (!setupStatus(deps.db).needsFirstAdmin) throw new PosError('CONFLICTO', 'Esta caja ya tiene usuarios.');

  requireStation(deps.db);

  const passwordHash = await hashPassword(input.password); // fuera de la transacción: es asíncrono
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  const id = randomUUID();

  deps.db.transaction((tx) => {
    // Otra vez dentro de la transacción: dos llamadas a la vez no crean dos «primeros» admins.
    if (userCount(tx) > 0) throw new PosError('CONFLICTO', 'Esta caja ya tiene usuarios.');
    requireStation(tx);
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
