import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, branches, operators, settings } from '../db/schema';
import { AuthService } from './auth';
import { createBranch, createFirstAdmin, setupStatus } from './setup';
import { ensureDeviceId } from './station';
import { openTestDb, seedBranch, seedOperator, type TestDb } from './test-db';

let t: TestDb;

beforeEach(() => { t = openTestDb(); });
afterEach(() => t.cleanup());

describe('sucursal de la caja', () => {
  beforeEach(() => { ensureDeviceId(t.db); });

  it('la crea, la deja como la de esta caja y lo registra en la bitácora', () => {
    expect(setupStatus(t.db)).toEqual({ needsFirstAdmin: true, branch: null });
    const status = createBranch({ db: t.db, now: () => Date.parse('2026-12-12T15:00:00Z') }, { name: '  Región Óptima ' });
    const [branch] = t.db.select().from(branches).all();
    expect(branch).toMatchObject({ name: 'Región Óptima', nameKey: 'region optima', active: true, createdAt: '2026-12-12T15:00:00.000Z' });
    expect(status).toEqual({ needsFirstAdmin: true, branch: { id: branch!.id, name: 'Región Óptima' } });
    expect(t.db.select().from(auditLog).all()).toMatchObject([
      { action: 'sucursal.creada', operatorId: null, branchId: branch!.id, entity: 'branches', entityId: branch!.id, data: { nombre: 'Región Óptima' } },
    ]);
  });

  it('va en la misma transacción que su registro: si la bitácora falla, no queda la sucursal', () => {
    t.sqlite.exec("CREATE TRIGGER falla BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'sin bitácora'); END");
    expect(() => createBranch({ db: t.db }, { name: 'Centro' })).toThrow('sin bitácora');
    expect(t.db.select().from(branches).all()).toEqual([]);
    expect(setupStatus(t.db).branch).toBeNull();
  });

  it('solo una vez: la segunda responde CONFLICTO y no crea nada', () => {
    createBranch({ db: t.db }, { name: 'Centro' });
    expect(() => createBranch({ db: t.db }, { name: 'Norte' })).toThrow(expect.objectContaining({ code: 'CONFLICTO' }));
    expect(t.db.select().from(branches).all().map((b) => b.name)).toEqual(['Centro']);
    expect(t.db.select().from(auditLog).all()).toHaveLength(1);
  });

  it('sin sucursal no se crea el primer admin', async () => {
    await expect(createFirstAdmin({ db: t.db, audit: t.audit }, { name: 'Ivan', password: 'clave-del-dueno' }))
      .rejects.toMatchObject({ code: 'CONFLICTO', message: 'La caja no tiene sucursal.' });
    expect(t.db.select().from(operators).all()).toEqual([]);
  });
});

describe('primer administrador', () => {
  beforeEach(() => { seedBranch(t.db); });

  it('con la base vacía pide el primer admin; al crearlo ya no', async () => {
    expect(setupStatus(t.db)).toMatchObject({ needsFirstAdmin: true, branch: { name: 'Centro' } });
    const status = await createFirstAdmin({ db: t.db, audit: t.audit }, { name: '  Ivan  ', password: 'clave-del-dueno' });
    expect(status).toMatchObject({ needsFirstAdmin: false, branch: { name: 'Centro' } });

    const [admin] = t.db.select().from(operators).all();
    expect(admin).toMatchObject({ name: 'Ivan', role: 'admin', active: true, mustChangePassword: false, permissions: [] });
    expect(admin!.createdAt).toBe(admin!.updatedAt);

    // Entra con la contraseña que eligió, sin tener que cambiarla.
    const op = await new AuthService(t.db, t.audit, () => undefined).login(admin!.id, 'clave-del-dueno');
    expect(op.mustChangePassword).toBe(false);
  });

  it('si ya hay usuarios responde CONFLICTO y no crea nada', async () => {
    await seedOperator(t.db, { role: 'personal' }); // aunque no sea admin: ya no es una caja nueva
    await expect(createFirstAdmin({ db: t.db, audit: t.audit }, { name: 'Otro', password: 'clave-larga' }))
      .rejects.toMatchObject({ code: 'CONFLICTO' });
    expect(t.db.select().from(operators).all()).toHaveLength(1);
  });

  it('dos llamadas a la vez crean un solo admin', async () => {
    const results = await Promise.allSettled([
      createFirstAdmin({ db: t.db, audit: t.audit }, { name: 'Uno', password: 'clave-larga' }),
      createFirstAdmin({ db: t.db, audit: t.audit }, { name: 'Dos', password: 'clave-larga' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(t.db.select().from(operators).all()).toHaveLength(1);
  });

  it('en settings solo está la identidad de la caja, y no deja la contraseña en la bitácora', async () => {
    await createFirstAdmin({ db: t.db, audit: t.audit }, { name: 'Ivan', password: 'clave-del-dueno' });
    expect(t.db.select().from(settings).all().map((r) => r.key).sort()).toEqual(['branch_id', 'device_id']);
    expect(JSON.stringify(t.audited)).not.toContain('clave-del-dueno');
    expect(t.audited.map((e) => e.action)).toEqual(['negocio.primer_admin']);
  });
});
