// De Mostrador (services/auth.test.ts). Sin el caso del PIN migrado: Koko's nace con contraseñas.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { can } from '@pos/core';
import type { CurrentOperator } from '@pos/contracts';
import { loginLocks, operators } from '../db/schema';
import { AuthService, LOCK_MS } from './auth';
import { openTestDb, seedOperator, TEST_PASSWORD, type TestDb } from './test-db';
import { UsersService } from './users';

let t: TestDb;
let clock: number;
let events: Array<CurrentOperator | null>;
const START = Date.parse('2026-12-12T15:00:00Z');

const makeAuth = () => new AuthService(t.db, t.audit, (op) => events.push(op), () => clock);
const row = (id: string) => t.db.select().from(operators).where(eq(operators.id, id)).get()!;
const lock = (id: string) => t.db.select().from(loginLocks).where(eq(loginLocks.operatorId, id)).get();

beforeEach(() => {
  t = openTestDb();
  clock = START;
  events = [];
});
afterEach(() => t.cleanup());

describe('inicio de sesión', () => {
  it('entra con la contraseña correcta y la sesión queda en main', async () => {
    const ana = await seedOperator(t.db, { name: 'Ana' });
    const auth = makeAuth();
    const op = await auth.login(ana.id, TEST_PASSWORD);
    expect(op).toMatchObject({ id: ana.id, name: 'Ana', role: 'personal', mustChangePassword: false });
    expect(auth.current()?.id).toBe(ana.id);
    expect(events.at(-1)?.id).toBe(ana.id);
  });

  it('un usuario que no existe o está desactivado responde NO_ENCONTRADO', async () => {
    const baja = await seedOperator(t.db, { active: false });
    const auth = makeAuth();
    await expect(auth.login(crypto.randomUUID(), 'lo-que-sea')).rejects.toMatchObject({ code: 'NO_ENCONTRADO' });
    await expect(auth.login(baja.id, TEST_PASSWORD)).rejects.toMatchObject({ code: 'NO_ENCONTRADO' });
    expect(lock(baja.id)).toBeUndefined(); // a un desactivado no se le cuentan intentos
  });

  it('una contraseña incorrecta dice cuántos intentos quedan', async () => {
    const u = await seedOperator(t.db);
    const auth = makeAuth();
    await expect(auth.login(u.id, 'mal')).rejects.toMatchObject({ code: 'CREDENCIALES', message: 'Contraseña incorrecta. Te quedan 4 intentos.' });
    await expect(auth.login(u.id, 'mal')).rejects.toMatchObject({ message: 'Contraseña incorrecta. Te quedan 3 intentos.' });
    expect(lock(u.id)?.failedAttempts).toBe(2);
  });

  it('un acierto deja el contador en cero', async () => {
    const u = await seedOperator(t.db);
    const auth = makeAuth();
    for (let i = 0; i < 4; i++) await expect(auth.login(u.id, 'mal')).rejects.toThrow();
    await auth.login(u.id, TEST_PASSWORD);
    expect(lock(u.id)).toBeUndefined();
    await expect(auth.login(u.id, 'mal')).rejects.toMatchObject({ message: 'Contraseña incorrecta. Te quedan 4 intentos.' });
  });

  it('listOperators da los activos, admins primero, sin permisos ni estado', async () => {
    await seedOperator(t.db, { name: 'Zoe', role: 'admin' });
    await seedOperator(t.db, { name: 'Ana' });
    await seedOperator(t.db, { name: 'Baja', active: false });
    const list = makeAuth().listOperators();
    expect(list.map((o) => o.name)).toEqual(['Zoe', 'Ana']);
    expect(Object.keys(list[0]!).sort()).toEqual(['id', 'name', 'role']);
  });
});

describe('el quinto intento se verifica antes de bloquear', () => {
  it('4 contraseñas incorrectas y luego la correcta: entra, no queda bloqueado y el contador vuelve a 0', async () => {
    const u = await seedOperator(t.db);
    const auth = makeAuth();
    for (let i = 0; i < 4; i++) await expect(auth.login(u.id, 'mal')).rejects.toMatchObject({ code: 'CREDENCIALES' });
    expect(lock(u.id)?.failedAttempts).toBe(4);

    const op = await auth.login(u.id, TEST_PASSWORD);
    expect(op.id).toBe(u.id);
    expect(lock(u.id)).toBeUndefined();

    auth.logout();
    for (let i = 0; i < 4; i++) await expect(auth.login(u.id, 'mal')).rejects.toMatchObject({ code: 'CREDENCIALES' });
    await expect(auth.login(u.id, 'mal')).rejects.toMatchObject({ code: 'BLOQUEADO' });
  });
});

describe('bloqueo por intentos', () => {
  const failFive = async (auth: AuthService, id: string) => {
    for (let i = 0; i < 4; i++) await expect(auth.login(id, 'mal')).rejects.toMatchObject({ code: 'CREDENCIALES' });
    await expect(auth.login(id, 'mal')).rejects.toMatchObject({ code: 'BLOQUEADO' });
  };

  it('el quinto fallo bloquea 5 minutos; con el bloqueo ni la contraseña correcta entra y no se cuenta más', async () => {
    const u = await seedOperator(t.db);
    const auth = makeAuth();
    await failFive(auth, u.id);
    expect(Date.parse(lock(u.id)!.lockedUntil!)).toBe(START + LOCK_MS);

    await expect(auth.login(u.id, TEST_PASSWORD)).rejects.toMatchObject({ code: 'BLOQUEADO', message: /Intenta en 5 minutos/ });
    await expect(auth.login(u.id, 'mal')).rejects.toMatchObject({ code: 'BLOQUEADO' });
    expect(lock(u.id)?.failedAttempts).toBe(5); // los intentos bloqueados no cuentan
    expect(auth.current()).toBeNull();
  });

  it('el bloqueo sobrevive a reiniciar la app (otro servicio y la base reabierta)', async () => {
    const u = await seedOperator(t.db);
    await failFive(makeAuth(), u.id);
    t.sqlite.close();
    const root = t.root;
    t = openTestDb(root); // mismo archivo
    await expect(makeAuth().login(u.id, TEST_PASSWORD)).rejects.toMatchObject({ code: 'BLOQUEADO' });
  });

  it('el bloqueo de un usuario no afecta a otro', async () => {
    const a = await seedOperator(t.db);
    const b = await seedOperator(t.db);
    const auth = makeAuth();
    await failFive(auth, a.id);
    await expect(auth.login(b.id, TEST_PASSWORD)).resolves.toMatchObject({ id: b.id });
  });

  it('al vencer, entra con la correcta', async () => {
    const u = await seedOperator(t.db);
    const auth = makeAuth();
    await failFive(auth, u.id);
    clock = START + LOCK_MS - 1;
    await expect(auth.login(u.id, TEST_PASSWORD)).rejects.toMatchObject({ code: 'BLOQUEADO' });
    clock = START + LOCK_MS;
    await expect(auth.login(u.id, TEST_PASSWORD)).resolves.toMatchObject({ id: u.id });
  });

  it('al vencer, el siguiente fallo cuenta como 1 (no como 6) y no vuelve a bloquear', async () => {
    const u = await seedOperator(t.db);
    const auth = makeAuth();
    await failFive(auth, u.id);
    clock = START + LOCK_MS + 1000;
    await expect(auth.login(u.id, 'mal')).rejects.toMatchObject({ code: 'CREDENCIALES', message: 'Contraseña incorrecta. Te quedan 4 intentos.' });
    expect(lock(u.id)).toMatchObject({ failedAttempts: 1, lockedUntil: null });
  });

  it('el admin desbloquea y el personal entra', async () => {
    const admin = await seedOperator(t.db, { role: 'admin', name: 'Dueña' });
    const ana = await seedOperator(t.db, { name: 'Ana' });
    const auth = makeAuth();
    await failFive(auth, ana.id);

    await auth.login(admin.id, TEST_PASSWORD);
    const users = new UsersService(t.db, t.audit, auth, () => clock);
    expect(users.list().find((u) => u.id === ana.id)?.lockedUntil).not.toBeNull();
    users.unlock(ana.id);
    expect(users.list().find((u) => u.id === ana.id)?.lockedUntil).toBeNull();
    auth.logout();

    await expect(auth.login(ana.id, TEST_PASSWORD)).resolves.toMatchObject({ id: ana.id });
  });

  it('una ráfaga de intentos en paralelo no logra más de 5 pruebas, ni siquiera con la correcta al final', async () => {
    const u = await seedOperator(t.db);
    const auth = makeAuth();
    const results = await Promise.allSettled([
      ...Array.from({ length: 7 }, () => auth.login(u.id, 'mal')),
      auth.login(u.id, TEST_PASSWORD),
    ]);
    const codes = results.map((r) => (r.status === 'rejected' ? (r.reason as { code: string }).code : 'OK'));
    expect(codes).not.toContain('OK');
    expect(codes.filter((c) => c === 'CREDENCIALES')).toHaveLength(4);
    expect(lock(u.id)?.failedAttempts).toBe(5);
  });
});

describe('sesión sin caché', () => {
  it('si el admin le quita un permiso al personal, la siguiente llamada ya no lo tiene', async () => {
    const u = await seedOperator(t.db, { permissions: ['caja.salida'] });
    const auth = makeAuth();
    await auth.login(u.id, TEST_PASSWORD);
    expect(can(auth.current()!, 'caja.salida')).toBe(true);

    t.db.update(operators).set({ permissions: [] }).where(eq(operators.id, u.id)).run();
    expect(can(auth.current()!, 'caja.salida')).toBe(false);
  });

  it('un permiso solo de admin puesto a mano en la base no le sirve a un personal', async () => {
    const u = await seedOperator(t.db, { permissions: ['usuarios.admin', 'config.admin', 'inventada'] });
    const auth = makeAuth();
    await auth.login(u.id, TEST_PASSWORD);
    const op = auth.current()!;
    expect(op.permissions).toEqual([]);
    expect(can(op, 'config.admin')).toBe(false);
  });

  it('si desactivan al usuario con la sesión abierta, current() da null, avisa a la ventana y lo anota', async () => {
    const u = await seedOperator(t.db);
    const auth = makeAuth();
    await auth.login(u.id, TEST_PASSWORD);
    events.length = 0;

    t.db.update(operators).set({ active: false }).where(eq(operators.id, u.id)).run();
    expect(auth.current()).toBeNull();
    expect(events).toEqual([null]);
    expect(auth.current()).toBeNull(); // ya cerrada: no avisa dos veces
    expect(events).toHaveLength(1);
    expect(t.audited.filter((e) => e.action === 'sesion.cerrada_por_sistema')).toHaveLength(1);
  });

  it('si el admin cambia el rol del usuario con sesión, current() ya lo refleja', async () => {
    const u = await seedOperator(t.db, { role: 'admin' });
    const auth = makeAuth();
    await auth.login(u.id, TEST_PASSWORD);
    expect(can(auth.current()!, 'config.admin')).toBe(true);
    t.db.update(operators).set({ role: 'personal' }).where(eq(operators.id, u.id)).run();
    expect(can(auth.current()!, 'config.admin')).toBe(false);
  });
});

describe('cambio de contraseña', () => {
  it('cambiarla apaga la bandera de temporal; la vieja deja de servir', async () => {
    const u = await seedOperator(t.db, { password: 'temporal-123', mustChangePassword: true });
    const auth = makeAuth();
    await auth.login(u.id, 'temporal-123');
    expect(auth.current()?.mustChangePassword).toBe(true);

    await expect(auth.changePassword('equivocada', 'nueva-clave-9')).rejects.toMatchObject({ code: 'CREDENCIALES' });
    await expect(auth.changePassword('temporal-123', 'temporal-123')).rejects.toMatchObject({ code: 'VALIDACION' });
    const op = await auth.changePassword('temporal-123', 'nueva-clave-9');
    expect(op.mustChangePassword).toBe(false);
    expect(events.at(-1)?.mustChangePassword).toBe(false);
    expect(row(u.id).updatedAt).toBe(new Date(START).toISOString());

    auth.logout();
    await expect(auth.login(u.id, 'temporal-123')).rejects.toMatchObject({ code: 'CREDENCIALES' });
    await expect(auth.login(u.id, 'nueva-clave-9')).resolves.toMatchObject({ id: u.id });
  });

  it('cambiar la contraseña sin sesión responde SIN_SESION', async () => {
    await expect(makeAuth().changePassword('a', 'b')).rejects.toMatchObject({ code: 'SIN_SESION' });
  });

  it('logout cierra la sesión y avisa a la ventana', async () => {
    const u = await seedOperator(t.db);
    const auth = makeAuth();
    await auth.login(u.id, TEST_PASSWORD);
    auth.logout();
    expect(auth.current()).toBeNull();
    expect(events.at(-1)).toBeNull();
  });
});

describe('secretos', () => {
  it('ninguna contraseña ni hash llega a la bitácora, a las respuestas ni a settings', async () => {
    const admin = await seedOperator(t.db, { role: 'admin', password: 'clave-del-admin' });
    const auth = makeAuth();
    const responses: unknown[] = [];
    await expect(auth.login(admin.id, 'intento-equivocado-77')).rejects.toThrow();
    responses.push(await auth.login(admin.id, 'clave-del-admin'));
    responses.push(await auth.changePassword('clave-del-admin', 'clave-nueva-del-admin'));
    const users = new UsersService(t.db, t.audit, auth, () => clock);
    responses.push(await users.create({ name: 'Ana', role: 'personal', password: 'clave-de-ana-55' }));
    responses.push(users.list(), auth.listOperators(), auth.current(), events);

    const settingsRows = t.sqlite.prepare('SELECT * FROM settings').all();
    const dump = JSON.stringify([t.audited, responses, settingsRows]);
    for (const secret of ['clave-del-admin', 'intento-equivocado-77', 'clave-nueva-del-admin', 'clave-de-ana-55', 'scrypt$', 'passwordHash', 'password_hash']) {
      expect(dump).not.toContain(secret);
    }
    expect(dump).toContain('usuario.creado'); // sí se registró el alta
  });
});
