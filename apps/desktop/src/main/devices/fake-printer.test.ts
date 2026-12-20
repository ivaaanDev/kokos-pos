import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakePrinter, FAKE_PRINTER_FILE, FAKE_PRINTS_DIR, printedText } from './fake-printer';
import { jobBytes } from './print-job';
import type { PrintJob } from './printer';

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

  describe('el texto de cada trabajo', () => {
    const create = () => createFakePrinter(false, { POS_FAKE_PRINTER: 'Simulada', POS_DATA_DIR: dir })!.driver;
    const job = (patch: Partial<PrintJob>): PrintJob => ({ label: 'Pedido 5', ticket: null, kitchen: null, drawer: false, order: null, ...patch });
    const files = () => readdirSync(join(dir, FAKE_PRINTS_DIR)).sort();
    const send = (driver: ReturnType<typeof create>, patch: Partial<PrintJob>) => {
      const sent = job(patch);
      return driver.send('Simulada', jobBytes(sent), sent.label);
    };

    it('guarda ticket, cajón y cocina en su orden, con acentos y dónde corta', async () => {
      await send(create(), {
        ticket: [{ text: 'Piñón', double: true, bold: true }, { left: 'Envío', right: '$40.00' }], kitchen: [{ text: 'JAMÓN · «sin cebolla»' }], drawer: true,
      });
      expect(files()).toEqual(['001-pedido-5.txt']);
      expect(readFileSync(join(dir, FAKE_PRINTS_DIR, '001-pedido-5.txt'), 'utf8'))
        .toBe(`Piñón\n${'Envío'.padEnd(42)}$40.00\n[CAJÓN]\n[CORTE]\nJAMÓN · «sin cebolla»\n[CORTE]\n`);
    });

    it('uno por trabajo, con su nombre; atorado también, y la cuenta sigue al reabrir', async () => {
      await send(create(), { drawer: true });
      writeFileSync(join(dir, FAKE_PRINTER_FILE), 'atorada');
      const reopened = create();
      await send(reopened, { label: 'Pedido 5 CANCELADO', kitchen: [{ text: 'CANCELADO' }] });
      await send(reopened, { label: 'Cuenta del pedido 5', ticket: [{ text: 'CUENTA' }] });
      expect(files()).toEqual(['001-pedido-5.txt', '002-pedido-5-cancelado.txt', '003-cuenta-del-pedido-5.txt']);
      expect(readFileSync(join(dir, FAKE_PRINTS_DIR, '001-pedido-5.txt'), 'utf8')).toBe('[CAJÓN]\n'); // sin papel no hay corte
    });

    it('un byte que la caja no debería mandar se ve', () => {
      expect(printedText(Buffer.from([0x41, 0x1b, 0x42]))).toBe('A[0x1b]B');
    });

    it('la app instalada no guarda nada', () => {
      expect(createFakePrinter(true, { POS_FAKE_PRINTER: 'Simulada', POS_DATA_DIR: dir })).toBeNull();
      expect(existsSync(join(dir, FAKE_PRINTS_DIR))).toBe(false);
    });
  });
});
