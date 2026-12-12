import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getSetting } from './settings';
import { currentBranch, ensureDeviceId, requireStation } from './station';
import { openTestDb, seedBranch, type TestDb } from './test-db';

let t: TestDb;

beforeEach(() => { t = openTestDb(); });
afterEach(() => t.cleanup());

describe('identidad de la caja', () => {
  it('device_id se crea una sola vez y no cambia en los siguientes arranques', () => {
    const first = ensureDeviceId(t.db);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(ensureDeviceId(t.db)).toBe(first);
    expect(getSetting(t.db, 'device_id')).toBe(first);
  });

  it('sin sucursal, currentBranch es null y requireStation responde CONFLICTO', () => {
    ensureDeviceId(t.db);
    expect(currentBranch(t.db)).toBeNull();
    expect(() => requireStation(t.db)).toThrow(expect.objectContaining({ code: 'CONFLICTO', message: 'La caja no tiene sucursal.' }));
  });

  it('con sucursal, entrega los dos ids', () => {
    const { branchId, deviceId } = seedBranch(t.db, 'Centro');
    expect(currentBranch(t.db)).toEqual({ id: branchId, name: 'Centro' });
    expect(requireStation(t.db)).toEqual({ branchId, deviceId });
  });
});
