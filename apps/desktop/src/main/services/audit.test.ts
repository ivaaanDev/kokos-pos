import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditLog } from '../db/schema';
import { createAudit, writeAudit } from './audit';
import { AuthService } from './auth';
import { openTestDb, seedBranch, seedOperator, TEST_PASSWORD, type TestDb } from './test-db';

const NOW = Date.parse('2026-12-12T15:00:00Z');

let t: TestDb;
const log = { error: vi.fn() };

beforeEach(() => { t = openTestDb(); log.error.mockReset(); });
afterEach(() => t.cleanup());

const rows = () => t.db.select().from(auditLog).all();

describe('bitácora en la base', () => {
  it('guarda la acción con su hora, la sucursal y la caja', () => {
    const { branchId, deviceId } = seedBranch(t.db);
    createAudit(t.db, log, () => NOW)({ action: 'usuario.editado', operatorId: 'u1', entity: 'operators', entityId: 'u2', data: { nombre: 'Ana' } });
    expect(rows()).toEqual([{
      id: expect.any(String), at: '2026-12-12T15:00:00.000Z', branchId, deviceId,
      operatorId: 'u1', action: 'usuario.editado', entity: 'operators', entityId: 'u2', data: { nombre: 'Ana' },
    }]);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('la sesión queda registrada sin la contraseña, correcta o incorrecta', async () => {
    seedBranch(t.db);
    const ana = await seedOperator(t.db);
    const auth = new AuthService(t.db, createAudit(t.db, log), () => undefined);
    await expect(auth.login(ana.id, 'clave-equivocada')).rejects.toMatchObject({ code: 'CREDENCIALES' });
    await auth.login(ana.id, TEST_PASSWORD);
    auth.logout();
    expect(rows().map((r) => r.action).sort()).toEqual(['sesion.cierre', 'sesion.contrasena_incorrecta', 'sesion.inicio']);
    const text = JSON.stringify(rows());
    for (const secret of ['clave-equivocada', TEST_PASSWORD, ana.passwordHash]) expect(text).not.toContain(secret);
  });

  it('si no se puede guardar, no lanza y el registro completo queda en el log', () => {
    // Sin sucursal no hay a quién atribuirlo.
    createAudit(t.db, log, () => NOW)({ action: 'sesion.inicio', operatorId: 'u1' });
    expect(rows()).toEqual([]);
    expect(log.error).toHaveBeenCalledWith(
      '[bitácora] no se pudo guardar',
      JSON.stringify({ at: '2026-12-12T15:00:00.000Z', action: 'sesion.inicio', operatorId: 'u1' }),
      expect.objectContaining({ code: 'CONFLICTO' }),
    );
  });

  it('writeAudit va en la transacción de quien llama: si se deshace, el registro también', () => {
    seedBranch(t.db);
    expect(() => t.db.transaction((tx) => {
      writeAudit(tx, { action: 'prueba' }, new Date(NOW).toISOString());
      throw new Error('falla después');
    })).toThrow('falla después');
    expect(rows()).toEqual([]);
  });
});
