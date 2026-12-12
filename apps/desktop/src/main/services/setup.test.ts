import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { operators } from '../db/schema';
import { createLogAudit } from './audit';
import { AuthService } from './auth';
import { createFirstAdmin, setupStatus } from './setup';
import { openTestDb, seedOperator, type TestDb } from './test-db';

let t: TestDb;

beforeEach(() => { t = openTestDb(); });
afterEach(() => t.cleanup());

describe('configuración inicial', () => {
  it('con la base vacía pide el primer admin; al crearlo ya no', async () => {
    expect(setupStatus(t.db)).toEqual({ needsFirstAdmin: true });
    const status = await createFirstAdmin({ db: t.db, audit: t.audit }, { name: '  Ivan  ', password: 'clave-del-dueno' });
    expect(status).toEqual({ needsFirstAdmin: false });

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

  it('no escribe nada en settings ni deja la contraseña en la bitácora', async () => {
    await createFirstAdmin({ db: t.db, audit: t.audit }, { name: 'Ivan', password: 'clave-del-dueno' });
    expect(t.sqlite.prepare('SELECT * FROM settings').all()).toEqual([]);
    expect(JSON.stringify(t.audited)).not.toContain('clave-del-dueno');
    expect(t.audited.map((e) => e.action)).toEqual(['negocio.primer_admin']);
  });
});

describe('bitácora en el log', () => {
  it('escribe una línea [bitácora] con la acción y la hora', () => {
    const log = { info: vi.fn() };
    createLogAudit(log, () => Date.parse('2026-12-12T15:00:00Z'))({ action: 'sesion.inicio', operatorId: 'u1' });
    expect(log.info).toHaveBeenCalledWith('[bitácora]', JSON.stringify({ at: '2026-12-12T15:00:00.000Z', action: 'sesion.inicio', operatorId: 'u1' }));
  });
});
