import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakePrinter, FAKE_PRINTER_FILE } from './fake-printer';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'pos-fake-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('impresora simulada', () => {
  it('solo en desarrollo y con su propia carpeta de datos', () => {
    expect(createFakePrinter(false, { POS_FAKE_PRINTER: 'Simulada', POS_DATA_DIR: dir })?.summary.name).toBe('Simulada');
    expect(createFakePrinter(false, { POS_FAKE_PRINTER: 'Simulada' })).toBeNull();
    expect(createFakePrinter(false, { POS_DATA_DIR: dir })).toBeNull();
  });

  it('la app instalada la ignora siempre', () => {
    expect(createFakePrinter(true, { POS_FAKE_PRINTER: 'Simulada', POS_DATA_DIR: dir })).toBeNull();
  });

  it('atorada se queda con el trabajo hasta que se compone o se cancela', async () => {
    const { driver } = createFakePrinter(false, { POS_FAKE_PRINTER: 'Simulada', POS_DATA_DIR: dir })!;
    expect(await driver.send('Simulada', Buffer.alloc(0))).toMatchObject({ result: 'printed' });
    writeFileSync(join(dir, FAKE_PRINTER_FILE), 'atorada\n');
    expect(await driver.send('Simulada', Buffer.alloc(0))).toMatchObject({ result: 'stuck' });
    expect(await driver.status('Simulada')).toMatchObject({ jobs: 1 });
    expect(await driver.cancel('Simulada')).toEqual({ found: 1, gone: true });
    await driver.send('Simulada', Buffer.alloc(0));
    writeFileSync(join(dir, FAKE_PRINTER_FILE), 'lista');
    expect(await driver.status('Simulada')).toMatchObject({ jobs: 0 });
  });
});
