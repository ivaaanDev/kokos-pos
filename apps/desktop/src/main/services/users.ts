// Administración de usuarios. De Mostrador (services/users.ts), sin celular ni outbox (llegan en la F).
// El permiso `usuarios.admin` lo exige el canal IPC; aquí se revisan las reglas del negocio:
//   - Nunca se borra un usuario: se desactiva.
//   - El negocio nunca se queda sin un admin activo (se revisa dentro de la misma transacción que el cambio).
//   - Nadie se desactiva ni se cambia el rol a sí mismo.
//   - A un personal no se le dan permisos solo de admin ni claves desconocidas: la petición se rechaza.
//   - La bitácora no lleva contraseñas ni hashes.

import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { defaultPersonalPermissions, forbiddenForPersonal, isPermission, sanitizePersonalPermissions, type Role } from '@pos/core';
import type { CurrentOperator, UserSummary } from '@pos/contracts';
import type { Db } from '../db';
import { loginLocks, operators } from '../db/schema';
import { PosError } from '../errors';
import type { Audit } from './audit';
import { toCurrentOperator, type Clock, type OperatorRow, type Tx } from './auth';
import { hashPassword } from './password';

/** Lo que `UsersService` necesita de la sesión. Es `AuthService`, pero así las pruebas pueden suplantarlo. */
export interface SessionView {
  current(): CurrentOperator | null;
  refresh(): void;
}

const sameName = (a: string, b: string): boolean => a.trim().toLocaleLowerCase('es-MX') === b.trim().toLocaleLowerCase('es-MX');

/** Rechaza la lista si trae algo que un personal no puede tener. Main lo revisa aunque la ventana no lo ofrezca. */
function assertGrantable(list: readonly string[] | undefined): void {
  if (!list) return;
  const bad = forbiddenForPersonal(list);
  if (bad.length === 0) return;
  if (bad.some((p) => isPermission(p))) throw new PosError('VALIDACION', 'Ese permiso es solo para administradores.');
  throw new PosError('VALIDACION', 'Ese permiso no existe.');
}

export class UsersService {
  constructor(
    private readonly db: Db,
    private readonly audit: Audit,
    private readonly session: SessionView,
    private readonly now: Clock = Date.now,
  ) {}

  list(): UserSummary[] {
    return this.db.select().from(operators).orderBy(asc(operators.role), asc(operators.name)).all().map((row) => this.#summary(row));
  }

  async create(input: { name: string; role: Role; password: string; permissions?: readonly string[] | undefined }): Promise<UserSummary> {
    const actor = this.#actor();
    assertGrantable(input.permissions);
    const passwordHash = await hashPassword(input.password); // asíncrono: fuera de la transacción
    const at = new Date(this.now()).toISOString();
    const name = input.name.trim();

    const row = this.db.transaction((tx) => {
      this.#assertNameFree(tx, name);
      return tx.insert(operators).values({
        id: randomUUID(),
        name,
        role: input.role,
        passwordHash,
        permissions: input.role === 'admin' ? [] : sanitizePersonalPermissions(input.permissions ?? defaultPersonalPermissions()),
        // La contraseña la puso el admin: quien entra elige la suya.
        mustChangePassword: true,
        createdAt: at,
        updatedAt: at,
      }).returning().get();
    });

    this.audit({
      action: 'usuario.creado', operatorId: actor.id, entity: 'operators', entityId: row.id,
      data: { nombre: row.name, rol: row.role, permisos: row.permissions },
    });
    return this.#summary(row);
  }

  update(input: { id: string; name?: string | undefined; role?: Role | undefined; permissions?: readonly string[] | undefined }): UserSummary {
    const actor = this.#actor();
    assertGrantable(input.permissions);

    const { before, after } = this.db.transaction((tx) => {
      const current = this.#find(tx, input.id);
      const role = input.role ?? current.role;
      if (role !== current.role) {
        if (current.id === actor.id) throw new PosError('CONFLICTO', 'No puedes cambiar tu propio rol.');
        if (current.role === 'admin' && current.active) this.#assertOtherAdmin(tx, current.id);
      }
      const name = input.name?.trim() ?? current.name;
      if (!sameName(name, current.name)) this.#assertNameFree(tx, name, current.id);

      const permissions = role === 'admin'
        ? []
        : sanitizePersonalPermissions(input.permissions ?? (current.role === 'admin' ? defaultPersonalPermissions() : current.permissions));
      const updated = tx.update(operators)
        .set({ name, role, permissions, updatedAt: new Date(this.now()).toISOString() })
        .where(eq(operators.id, current.id))
        .returning()
        .get();
      return { before: current, after: updated };
    });

    this.audit({
      action: 'usuario.editado', operatorId: actor.id, entity: 'operators', entityId: after.id,
      data: {
        nombre: after.name, rol: after.role, permisos: after.permissions,
        antes: { nombre: before.name, rol: before.role, permisos: before.permissions },
      },
    });
    if (after.id === actor.id) this.session.refresh();
    return this.#summary(after);
  }

  /** Contraseña temporal para otro usuario (debe cambiarla al entrar). La propia no queda como temporal. */
  async setPassword(id: string, password: string): Promise<UserSummary> {
    const actor = this.#actor();
    this.#find(this.db, id);
    const passwordHash = await hashPassword(password);
    const row = this.db.transaction((tx) => {
      this.#find(tx, id);
      return tx.update(operators)
        .set({ passwordHash, mustChangePassword: id !== actor.id, updatedAt: new Date(this.now()).toISOString() })
        .where(eq(operators.id, id))
        .returning()
        .get();
    });
    this.audit({ action: 'usuario.contrasena_restablecida', operatorId: actor.id, entity: 'operators', entityId: id });
    if (id === actor.id) this.session.refresh();
    return this.#summary(row);
  }

  setActive(id: string, active: boolean): UserSummary {
    const actor = this.#actor();
    const row = this.db.transaction((tx) => {
      const current = this.#find(tx, id);
      if (!active && current.active) {
        if (current.id === actor.id) throw new PosError('CONFLICTO', 'No puedes desactivar tu propio usuario.');
        if (current.role === 'admin') this.#assertOtherAdmin(tx, current.id);
      }
      return tx.update(operators)
        .set({ active, updatedAt: new Date(this.now()).toISOString() })
        .where(eq(operators.id, id))
        .returning()
        .get();
    });
    this.audit({
      action: active ? 'usuario.activado' : 'usuario.desactivado', operatorId: actor.id, entity: 'operators', entityId: id,
      data: { nombre: row.name },
    });
    return this.#summary(row);
  }

  /** Quita el bloqueo por intentos en esta caja. */
  unlock(id: string): UserSummary {
    const actor = this.#actor();
    const row = this.db.transaction((tx) => {
      const found = this.#find(tx, id);
      tx.delete(loginLocks).where(eq(loginLocks.operatorId, id)).run();
      return found;
    });
    this.audit({ action: 'usuario.desbloqueado', operatorId: actor.id, entity: 'operators', entityId: id, data: { nombre: row.name } });
    return this.#summary(row);
  }

  #actor(): CurrentOperator {
    const operator = this.session.current();
    if (!operator) throw new PosError('SIN_SESION', 'Inicia sesión para continuar.');
    return operator;
  }

  #find(tx: Tx | Db, id: string): OperatorRow {
    const row = tx.select().from(operators).where(eq(operators.id, id)).get();
    if (!row) throw new PosError('NO_ENCONTRADO', 'Ese usuario no existe.');
    return row;
  }

  #assertNameFree(tx: Tx, name: string, exceptId?: string): void {
    const taken = tx.select({ id: operators.id, name: operators.name }).from(operators).all()
      .some((o) => o.id !== exceptId && sameName(o.name, name));
    if (taken) throw new PosError('CONFLICTO', 'Ya existe un usuario con ese nombre.');
  }

  /** Debe quedar al menos otro admin activo además de `exceptId`. */
  #assertOtherAdmin(tx: Tx, exceptId: string): void {
    const others = tx.select({ id: operators.id, role: operators.role, active: operators.active }).from(operators).all()
      .filter((o) => o.id !== exceptId && o.role === 'admin' && o.active);
    if (others.length === 0) throw new PosError('CONFLICTO', 'El negocio no puede quedarse sin un administrador activo.');
  }

  #summary(row: OperatorRow): UserSummary {
    const lock = this.db.select().from(loginLocks).where(eq(loginLocks.operatorId, row.id)).get();
    const locked = lock?.lockedUntil != null && Date.parse(lock.lockedUntil) > this.now();
    return {
      id: row.id,
      name: row.name,
      role: row.role,
      permissions: toCurrentOperator(row).permissions,
      active: row.active,
      mustChangePassword: row.mustChangePassword,
      lockedUntil: locked ? lock.lockedUntil : null,
    };
  }
}
