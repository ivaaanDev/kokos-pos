import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrintError } from './print-error';
import { createPrintTest, fakePrinter } from './print-test';

const POS80 = { name: 'POS80', description: '' };
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const printHtml = vi.fn<(printer: string, html: string) => Promise<void>>();
const printRaw = vi.fn<(printer: string, bytes: Buffer) => Promise<void>>();
const printTest = () => createPrintTest({ log, listPrinters: async () => [POS80], printHtml, printRaw });

beforeEach(() => {
  vi.resetAllMocks();
  printHtml.mockResolvedValue();
  printRaw.mockResolvedValue();
});

describe('prueba de impresora', () => {
  it('cada método usa su camino y deja una línea en el log', async () => {
    expect(await printTest().run({ method: 'raw', printer: 'POS80' })).toMatchObject({ ok: true });
    expect(printRaw).toHaveBeenCalledExactlyOnceWith('POS80', expect.any(Buffer));
    expect(printHtml).not.toHaveBeenCalled();
    expect(await printTest().run({ method: 'driver', printer: 'POS80' })).toMatchObject({ ok: true });
    expect(printHtml).toHaveBeenCalledExactlyOnceWith('POS80', expect.stringContaining('<!doctype html>'));
    expect(log.info.mock.calls.map(([line]) => line as string)).toEqual([
      expect.stringMatching(/^\[impresión\] método=raw impresora="POS80" ms=\d+ resultado=ok$/),
      expect.stringMatching(/^\[impresión\] método=driver impresora="POS80" ms=\d+ resultado=ok$/),
    ]);
  });

  it('un fallo no lanza: devuelve el mensaje, y el log lleva la causa', async () => {
    printRaw.mockRejectedValue(new PrintError('salida 101801', 'No se pudo abrir la impresora.'));
    expect(await printTest().run({ method: 'raw', printer: 'POS80' })).toMatchObject({ ok: false, message: 'No se pudo abrir la impresora.' });
    expect(log.error).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/resultado=falló \(salida 101801\)$/));
  });

  it('un error inesperado no enseña su detalle a la ventana', async () => {
    printHtml.mockRejectedValue(new Error('EACCES C:\\Users\\algo'));
    const result = await printTest().run({ method: 'driver', printer: 'POS80' });
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain('EACCES');
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it('solo acepta una impresora instalada, y una rechazada no deja trabada la siguiente', async () => {
    const test = printTest();
    await expect(test.run({ method: 'raw', printer: 'Otra' })).rejects.toMatchObject({ code: 'NO_ENCONTRADO' });
    expect(printRaw).not.toHaveBeenCalled();
    expect(await test.run({ method: 'raw', printer: 'POS80' })).toMatchObject({ ok: true });
  });

  it('una prueba a la vez', async () => {
    let finish = () => {};
    printRaw.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const test = printTest();
    const first = test.run({ method: 'raw', printer: 'POS80' });
    await expect(test.run({ method: 'driver', printer: 'POS80' })).rejects.toMatchObject({ code: 'CONFLICTO' });
    finish();
    expect(await first).toMatchObject({ ok: true });
    expect(printHtml).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(1);
  });
});

describe('impresora simulada', () => {
  const env = { POS_FAKE_PRINTER: 'Simulada', POS_DATA_DIR: '/tmp/x' };

  it('solo en desarrollo y con su propia carpeta de datos', () => {
    expect(fakePrinter(false, env)).toMatchObject({ name: 'Simulada' });
    expect(fakePrinter(false, { POS_FAKE_PRINTER: 'Simulada' })).toBeNull();
    expect(fakePrinter(false, { POS_DATA_DIR: '/tmp/x' })).toBeNull();
  });

  it('la app instalada la ignora siempre', () => {
    expect(fakePrinter(true, env)).toBeNull();
  });
});
