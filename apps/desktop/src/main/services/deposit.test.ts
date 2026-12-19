import { afterEach, beforeEach, expect, it } from 'vitest';
import { MIN_DEPOSIT_CENTS } from '@pos/core';
import { auditLog } from '../db/schema';
import { getMinDeposit, setMinDeposit } from './deposit';
import { setSetting } from './settings';
import { openTestDb, seedBranch, type TestDb } from './test-db';

let t: TestDb;
const at = Date.parse('2026-12-19T18:00:00.000Z');
const audited = () => t.db.select().from(auditLog).all();

beforeEach(() => {
  t = openTestDb();
  seedBranch(t.db);
});
afterEach(() => t.cleanup());

it('empieza en $100.00; al cambiarlo queda quién, cuánto y cuánto era', () => {
  expect(getMinDeposit(t.db)).toBe(MIN_DEPOSIT_CENTS);
  expect(setMinDeposit(t.db, 15000, 'ana', () => at)).toBe(15000);
  expect(getMinDeposit(t.db)).toBe(15000);
  expect(audited()).toMatchObject([{ action: 'anticipo.minimo', operatorId: 'ana', at: '2026-12-19T18:00:00.000Z', data: { minimo: 15000, anterior: 10000 } }]);
});

it('guardar el mismo no deja registro, y $0.00 vale', () => {
  setMinDeposit(t.db, MIN_DEPOSIT_CENTS, 'ana');
  expect(audited()).toEqual([]);
  expect(setMinDeposit(t.db, 0, 'ana')).toBe(0);
  expect(getMinDeposit(t.db)).toBe(0);
});

it('un valor dañado en la base no deja sin mínimo', () => {
  for (const value of ['', 'cien', '-5', '1.5']) {
    setSetting(t.db, 'min_deposit_cents', value, 'x');
    expect(getMinDeposit(t.db), value).toBe(MIN_DEPOSIT_CENTS);
  }
});
