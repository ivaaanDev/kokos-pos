// De Mostrador (services/users.test.ts), sin celular ni outbox.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CurrentOperator } from '@pos/contracts';
import { loginLocks, operators } from '../db/schema';
import { AuthService, toCurrentOperator } from './auth';
import { verifyPassword } from './password';
import { openTestDb, seedOperator, TEST_PASSWORD, type TestDb } from './test-db';
import { UsersService, type SessionView } from './users';

let t: TestDb;
let events: Array<CurrentOperator | null>;
const row = (id: string) => t.db.select().from(operators).where(eq(operators.id, id)).get()!;

/** Sesión de mentira: el servicio solo necesita saber quién actúa. */
const actingAs = (id: string): SessionView => ({
  current: () => toCurrentOperator(row(id)),
  refresh: () => events.push(toCurrentOperator(row(id))),
});

beforeEach(() => {
  t = openTestDb();
  events = [];
});
afterEach(() => t.cleanup());

describe('alta', () => {
  it('crea un personal con los permisos por omisión y contraseña temporal', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    const ana = await users.create({ name: '  Ana  ', role: 'personal', password: 'clave-de-ana' });

    expect(ana).toMatchObject({ name: 'Ana', role: 'personal', active: true, mustChangePassword: true, lockedUntil: null });
    expect([...ana.permissions].sort()).toEqual([
      'caja.abrir', 'caja.entrada', 'caja.salida', 'comanda.cancelar', 'comanda.crear', 'venta.cobrar', 'venta.reimprimir',
    ]);
    expect(await verifyPassword('clave-de-ana', row(ana.id).passwordHash)).toBe(true);
    expect(row(ana.id).id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('crea un personal con los permisos marcados', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    const ana = await users.create({ name: 'Ana', role: 'personal', password: 'clave-de-ana', permissions: ['venta.cobrar', 'caja.corte'] });
    expect(ana.permissions).toEqual(['venta.cobrar', 'caja.corte']);
  });

  it('un permiso solo de admin o inventado se rechaza, aunque la ventana lo mande', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    const base = { name: 'Ana', role: 'personal' as const, password: 'clave-de-ana' };
    await expect(users.create({ ...base, permissions: ['venta.cobrar', 'usuarios.admin'] }))
      .rejects.toMatchObject({ code: 'VALIDACION', message: 'Ese permiso es solo para administradores.' });
    await expect(users.create({ ...base, permissions: ['config.admin'] })).rejects.toMatchObject({ code: 'VALIDACION' });
    await expect(users.create({ ...base, permissions: ['inventado'] }))
      .rejects.toMatchObject({ code: 'VALIDACION', message: 'Ese permiso no existe.' });
    expect(users.list()).toHaveLength(1); // no se creó nada

    const ana = await users.create(base);
    expect(() => users.update({ id: ana.id, permissions: ['config.admin'] })).toThrowError(/solo para administradores/);
    expect(row(ana.id).permissions).not.toContain('config.admin');
  });

  it('un admin nuevo no guarda permisos: los tiene todos', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    const otro = await users.create({ name: 'Beto', role: 'admin', password: 'clave-de-beto', permissions: ['venta.cobrar'] });
    expect(otro.permissions).toEqual([]);
    expect(row(otro.id).permissions).toEqual([]);
  });

  it('no deja repetir el nombre, sin importar mayúsculas ni espacios, ni siquiera el de un usuario desactivado', async () => {
    const admin = await seedOperator(t.db, { role: 'admin', name: 'Dueña' });
    await seedOperator(t.db, { name: 'Ana', active: false });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    await expect(users.create({ name: ' ana ', role: 'personal', password: 'clave-larga' })).rejects.toMatchObject({ code: 'CONFLICTO' });
    await expect(users.create({ name: 'DUEÑA', role: 'personal', password: 'clave-larga' })).rejects.toMatchObject({ code: 'CONFLICTO' });
  });

  it('sin sesión no se puede crear nada', async () => {
    const users = new UsersService(t.db, t.audit, { current: () => null, refresh: () => undefined });
    await expect(users.create({ name: 'Ana', role: 'personal', password: 'clave-larga' })).rejects.toMatchObject({ code: 'SIN_SESION' });
  });
});

describe('el negocio no se queda sin administrador', () => {
  it('el único admin no puede desactivarse ni cambiarse el rol a sí mismo', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    expect(() => users.setActive(admin.id, false)).toThrowError(/propio usuario/);
    expect(() => users.update({ id: admin.id, role: 'personal' })).toThrowError(/propio rol/);
    expect(row(admin.id)).toMatchObject({ active: true, role: 'admin' });
  });

  it('aunque otro usuario lo intente, el último admin activo no se puede desactivar ni pasar a personal', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const otro = await seedOperator(t.db, { role: 'personal' });
    const users = new UsersService(t.db, t.audit, actingAs(otro.id)); // quien actúa no es el admin
    expect(() => users.setActive(admin.id, false)).toThrowError(/sin un administrador activo/);
    expect(() => users.update({ id: admin.id, role: 'personal' })).toThrowError(/sin un administrador activo/);
    expect(row(admin.id)).toMatchObject({ active: true, role: 'admin' });
  });

  it('un admin desactivado no cuenta: si el otro admin está de baja, el único activo queda protegido', async () => {
    const a = await seedOperator(t.db, { role: 'admin' });
    await seedOperator(t.db, { role: 'admin', active: false });
    const otro = await seedOperator(t.db, { role: 'personal' });
    const users = new UsersService(t.db, t.audit, actingAs(otro.id));
    expect(() => users.setActive(a.id, false)).toThrowError(/sin un administrador activo/);
  });

  it('con dos admins activos, uno sí puede desactivar o bajar de rol al otro', async () => {
    const a = await seedOperator(t.db, { role: 'admin', name: 'A' });
    const b = await seedOperator(t.db, { role: 'admin', name: 'B' });
    const c = await seedOperator(t.db, { role: 'admin', name: 'C' });
    const users = new UsersService(t.db, t.audit, actingAs(a.id));
    expect(users.setActive(b.id, false).active).toBe(false);
    expect(users.update({ id: c.id, role: 'personal' }).role).toBe('personal');
    // ya solo queda A activo como admin
    const nuevo = await seedOperator(t.db, { role: 'personal', name: 'D' });
    expect(() => new UsersService(t.db, t.audit, actingAs(nuevo.id)).setActive(a.id, false)).toThrowError(/sin un administrador activo/);
  });

  it('desactivar a un personal y volver a activarlo funciona; nunca se borra', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const ana = await seedOperator(t.db, { name: 'Ana' });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    expect(users.setActive(ana.id, false).active).toBe(false);
    expect(users.list().map((u) => u.id)).toContain(ana.id);
    expect(users.setActive(ana.id, true).active).toBe(true);
  });
});

describe('edición y contraseña', () => {
  it('pasar de admin a personal sin permisos explícitos le da los de omisión; pasar a admin los limpia', async () => {
    const a = await seedOperator(t.db, { role: 'admin', name: 'A' });
    const b = await seedOperator(t.db, { role: 'admin', name: 'B' });
    const users = new UsersService(t.db, t.audit, actingAs(a.id));
    expect(users.update({ id: b.id, role: 'personal' }).permissions).toContain('venta.cobrar');
    expect(users.update({ id: b.id, role: 'admin' }).permissions).toEqual([]);
  });

  it('editar el nombre respeta que sea único y cambia updated_at', async () => {
    const admin = await seedOperator(t.db, { role: 'admin', name: 'Dueña' });
    const ana = await seedOperator(t.db, { name: 'Ana' });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id), () => Date.parse('2026-12-12T18:00:00Z'));
    expect(() => users.update({ id: ana.id, name: 'dueña' })).toThrowError(/ese nombre/);
    expect(users.update({ id: ana.id, name: 'ANA' }).name).toBe('ANA'); // su propio nombre con otras mayúsculas
    expect(row(ana.id).updatedAt).toBe('2026-12-12T18:00:00.000Z');
  });

  it('editar los propios permisos avisa a la ventana', async () => {
    const a = await seedOperator(t.db, { role: 'admin', name: 'A' });
    const users = new UsersService(t.db, t.audit, actingAs(a.id));
    users.update({ id: a.id, name: 'A2' });
    expect(events).toHaveLength(1);
  });

  it('la contraseña que el admin le pone a otro es temporal; la propia no', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const ana = await seedOperator(t.db, { name: 'Ana' });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    expect((await users.setPassword(ana.id, 'otra-clave-12')).mustChangePassword).toBe(true);
    expect(await verifyPassword('otra-clave-12', row(ana.id).passwordHash)).toBe(true);
    expect((await users.setPassword(admin.id, 'mi-clave-nueva')).mustChangePassword).toBe(false);
    expect(events).toHaveLength(1); // avisó a la ventana porque tocó al usuario con sesión
  });

  it('desactivar al usuario con sesión abierta (por otro admin) cierra su sesión en la siguiente llamada', async () => {
    const a = await seedOperator(t.db, { role: 'admin', name: 'A' });
    const b = await seedOperator(t.db, { role: 'admin', name: 'B' });
    const auth = new AuthService(t.db, t.audit, (op) => events.push(op));
    await auth.login(b.id, TEST_PASSWORD);
    new UsersService(t.db, t.audit, actingAs(a.id)).setActive(b.id, false);
    expect(auth.current()).toBeNull();
  });

  it('desbloquear borra los intentos de esta caja', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const ana = await seedOperator(t.db, { name: 'Ana' });
    t.db.insert(loginLocks).values({ operatorId: ana.id, failedAttempts: 5, lockedUntil: '2099-01-01T00:00:00.000Z' }).run();
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    expect(users.list().find((u) => u.id === ana.id)?.lockedUntil).toBe('2099-01-01T00:00:00.000Z');
    expect(users.unlock(ana.id).lockedUntil).toBeNull();
    expect(t.db.select().from(loginLocks).all()).toHaveLength(0);
  });

  it('un usuario que no existe responde NO_ENCONTRADO', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    expect(() => users.unlock(crypto.randomUUID())).toThrowError(/no existe/);
    await expect(users.setPassword(crypto.randomUUID(), 'clave-larga')).rejects.toMatchObject({ code: 'NO_ENCONTRADO' });
  });
});

describe('lo que sale hacia la ventana', () => {
  it('la lista de usuarios y la bitácora no llevan hash, contraseña ni contadores', async () => {
    const admin = await seedOperator(t.db, { role: 'admin' });
    const users = new UsersService(t.db, t.audit, actingAs(admin.id));
    const ana = await users.create({ name: 'Ana', role: 'personal', password: 'clave-de-ana' });
    await users.setPassword(ana.id, 'clave-temporal-2');
    users.update({ id: ana.id, permissions: ['venta.cobrar'] });

    const dump = JSON.stringify([users.list(), t.audited]);
    for (const secret of ['clave-de-ana', 'clave-temporal-2', 'scrypt$', 'passwordHash', 'password_hash', 'failedAttempts', 'failed_attempts']) {
      expect(dump).not.toContain(secret);
    }
  });
});
