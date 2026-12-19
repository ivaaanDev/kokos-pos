// La cola de la caja con una impresora de mentira y el reloj detenido. La cola de Windows real se prueba en raw-print.test.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrinterStatus } from '@pos/contracts';
import { auditLog } from '../db/schema';
import { OPEN_DRAWER } from '../devices/escpos';
import { PrintError } from '../devices/print-error';
import type { PrintDriver, PrintJob, QueueReading, SendResult } from '../devices/printer';
import { DRAWER_MAX_WAIT_MS, IDLE_CHECK_MS, PrintingService, STUCK_CHECK_MS } from './printing';
import { getSetting, setSetting } from './settings';
import { openTestDb, seedBranch, type TestDb } from './test-db';

const reading = (patch: Partial<QueueReading> = {}): QueueReading => ({ jobs: 0, jobStatus: 0, printerStatus: 0, attributes: 0, ms: 100, ...patch });
const PRINTED: SendResult = { result: 'printed', reading: reading() };
const STUCK: SendResult = { result: 'stuck', reading: reading({ jobs: 1, printerStatus: 0x10 }) };
const job = (label: string, patch: Partial<PrintJob> = {}): PrintJob => ({ label, ticket: null, kitchen: [{ text: label }], drawer: false, ...patch });

const send = vi.fn<PrintDriver['send']>();
const status = vi.fn<PrintDriver['status']>();
const cancel = vi.fn<PrintDriver['cancel']>();
const emit = vi.fn<(status: PrinterStatus) => void>();
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
let t: TestDb;
let service: PrintingService;

const flush = () => vi.advanceTimersByTimeAsync(0);
const sent = () => send.mock.calls.map(([, bytes]) => /Pedido \d+/.exec(bytes.toString('latin1'))?.[0]);
const create = () => new PrintingService({
  db: t.db, session: { current: () => ({ id: 'op-1' }) }, audit: t.audit, log, emit,
  driver: { send, status, cancel }, listPrinters: async () => [{ name: 'POS80', description: '' }, { name: 'Otra', description: '' }],
});
const start = async () => { service = create(); service.start(); await flush(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.resetAllMocks();
  send.mockResolvedValue(PRINTED);
  status.mockResolvedValue(reading());
  cancel.mockResolvedValue({ found: 1, gone: true });
  t = openTestDb();
  seedBranch(t.db);
  setSetting(t.db, 'printer_name', 'POS80', '2026-12-18T12:00:00.000Z');
  await start();
});
afterEach(() => {
  service.stop();
  vi.useRealTimers();
  t.cleanup();
});

describe('imprimir', () => {
  it('manda a la impresora elegida y dice que salió de la cola', async () => {
    expect(await service.print(job('Pedido 1'))).toMatchObject({ result: 'printed' });
    expect(send).toHaveBeenCalledExactlyOnceWith('POS80', expect.any(Buffer));
    expect(service.status()).toEqual({ printer: 'POS80', state: 'ready', detail: null, notices: [] });
  });

  it('un trabajo a la vez y en orden', async () => {
    let finish = (_: SendResult) => {};
    send.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const first = service.print(job('Pedido 1'));
    const second = service.print(job('Pedido 2'));
    await flush();
    expect(sent()).toEqual(['Pedido 1']);
    finish(PRINTED);
    await Promise.all([first, second]);
    expect(sent()).toEqual(['Pedido 1', 'Pedido 2']);
  });

  it.each([
    ['esperado', new PrintError('salida 101722', 'No se pudo abrir la impresora.')],
    ['inesperado', new Error('EACCES C:\\Users\\algo')],
  ])('un fallo %s no lanza, no se repite y avisa; el siguiente sí se manda', async (_name, err) => {
    send.mockRejectedValueOnce(err);
    const outcome = await service.print(job('Pedido 1'));
    expect(outcome.result).toBe('failed');
    expect(outcome.message).not.toContain('EACCES');
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_MS * 3);
    expect(sent()).toEqual(['Pedido 1']);
    expect(service.status().notices).toEqual([{ kind: 'failed', title: expect.any(String), detail: 'No salió: Pedido 1 (cocina).' }]);
    expect(await service.print(job('Pedido 2'))).toMatchObject({ result: 'printed' });
    expect(service.dismissNotice().notices).toEqual([]);
  });

  it('sin impresora elegida no hace nada ni lanza', async () => {
    service.stop();
    t.sqlite.prepare("DELETE FROM settings WHERE key = 'printer_name'").run();
    await start();
    expect(service.configured).toBe(false);
    expect(await service.print(job('Pedido 1'))).toMatchObject({ result: 'unconfigured' });
    expect(service.status().state).toBe('unconfigured');
    expect(send).not.toHaveBeenCalled();
  });

  it('si alguien lo borra desde Windows, se dice', async () => {
    send.mockResolvedValueOnce({ result: 'cancelled', reading: reading() });
    expect(await service.print(job('Pedido 1'))).toMatchObject({ result: 'cancelled' });
    expect(service.status().notices[0]?.detail).toBe('Alguien canceló desde Windows: Pedido 1 (cocina).');
  });
});

describe('impresora atorada', () => {
  beforeEach(() => {
    send.mockResolvedValueOnce(STUCK);
    status.mockResolvedValue(reading({ jobs: 1, printerStatus: 0x10 }));
  });

  it('avisa, y los siguientes esperan en la caja sin mandarse a Windows', async () => {
    expect(await service.print(job('Pedido 1'))).toMatchObject({ result: 'stuck' });
    void service.print(job('Pedido 2'));
    await vi.advanceTimersByTimeAsync(STUCK_CHECK_MS * 4);
    expect(sent()).toEqual(['Pedido 1']);
    const now = service.status();
    expect(now).toMatchObject({ state: 'disconnected', detail: 'Sin papel', notices: [{ kind: 'stuck', title: 'La impresora no respondió' }] });
    expect(now.notices[0]?.detail).toContain('No ha salido: Pedido 1 (cocina). En espera: Pedido 2 (cocina).');
    expect(emit).toHaveBeenLastCalledWith(now);
  });

  it('al componerse sola se quita el aviso y siguen los que esperaban, una sola vez cada uno', async () => {
    await service.print(job('Pedido 1'));
    const second = service.print(job('Pedido 2'));
    status.mockResolvedValue(reading());
    await vi.advanceTimersByTimeAsync(STUCK_CHECK_MS);
    expect(await second).toMatchObject({ result: 'printed' });
    expect(sent()).toEqual(['Pedido 1', 'Pedido 2']);
    expect(service.status()).toMatchObject({ state: 'ready', notices: [] });
  });

  it('el que esperó de más sale sin abrir el cajón', async () => {
    await service.print(job('Pedido 1'));
    const second = service.print(job('Pedido 2', { drawer: true }));
    const onlyDrawer = service.print(job('Pedido 3', { kitchen: null, drawer: true }));
    await vi.advanceTimersByTimeAsync(DRAWER_MAX_WAIT_MS);
    status.mockResolvedValue(reading());
    await vi.advanceTimersByTimeAsync(STUCK_CHECK_MS);
    await second;
    expect(send.mock.calls[1]![1].includes(OPEN_DRAWER)).toBe(false);
    expect(await onlyDrawer).toMatchObject({ result: 'failed' });
    expect(send).toHaveBeenCalledTimes(2);
    expect(service.status().notices[0]?.detail).toBe('El cajón no se abrió: Pedido 3.');
  });

  it('cancelar borra lo atorado, descarta lo que espera, dice qué no salió y queda en la bitácora', async () => {
    await service.print(job('Pedido 1'));
    const second = service.print(job('Pedido 2'));
    status.mockResolvedValue(reading());
    const after = await service.cancelPending();
    expect(cancel).toHaveBeenCalledExactlyOnceWith('POS80');
    expect(await second).toMatchObject({ result: 'cancelled' });
    expect(after.notices).toEqual([{ kind: 'failed', title: expect.any(String), detail: 'Se canceló. No salió: Pedido 1 (cocina), Pedido 2 (cocina).' }]);
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_MS);
    expect(sent()).toEqual(['Pedido 1']);
    expect(t.audited).toEqual([expect.objectContaining({ action: 'impresion.cancelada', operatorId: 'op-1' })]);
    expect(await service.print(job('Pedido 4'))).toMatchObject({ result: 'printed' });
  });

  it('si salió justo antes de cancelar, no dice que falta', async () => {
    await service.print(job('Pedido 1'));
    cancel.mockResolvedValue({ found: 0, gone: true });
    expect((await service.cancelPending()).notices).toEqual([]);
  });

  it('si Windows no termina de borrar, el aviso sigue hasta que desaparece', async () => {
    await service.print(job('Pedido 1'));
    void service.print(job('Pedido 2'));
    cancel.mockResolvedValue({ found: 1, gone: false });
    expect((await service.cancelPending()).notices[0]).toMatchObject({ kind: 'stuck', detail: expect.stringContaining('Apaga la impresora') });
    status.mockResolvedValue(reading());
    await vi.advanceTimersByTimeAsync(STUCK_CHECK_MS);
    expect(service.status().notices).toEqual([expect.objectContaining({ kind: 'failed', detail: 'Se canceló. No salió: Pedido 1 (cocina), Pedido 2 (cocina).' })]);
    expect(sent()).toEqual(['Pedido 1']);
  });

  it('si cancelar falla, la caja no se queda detenida y dice que puede salir tarde', async () => {
    await service.print(job('Pedido 1'));
    cancel.mockRejectedValue(new PrintError('salida 1000005', 'Windows no dejó borrar el trabajo.'));
    expect((await service.cancelPending()).notices[0]).toMatchObject({ kind: 'failed', detail: 'No se pudo cancelar: Pedido 1 (cocina). Puede salir más tarde.' });
    expect(await service.print(job('Pedido 2'))).toMatchObject({ result: 'printed' });
  });

  it('no deja cambiar de impresora con algo pendiente', async () => {
    await service.print(job('Pedido 1'));
    await expect(service.select('Otra')).rejects.toMatchObject({ code: 'CONFLICTO' });
    expect(getSetting(t.db, 'printer_name')).toBe('POS80');
  });
});

it('si PowerShell no responde, no presume que salió cuando la cola está vacía', async () => {
  send.mockRejectedValueOnce(new PrintError('tiempo', 'Windows no respondió en 30 segundos.', true));
  expect(await service.print(job('Pedido 1'))).toMatchObject({ result: 'stuck' });
  await vi.advanceTimersByTimeAsync(STUCK_CHECK_MS);
  expect(service.status().notices).toEqual([expect.objectContaining({ kind: 'failed', detail: 'No se sabe si salió; revisa el papel: Pedido 1 (cocina).' })]);
});

describe('estado', () => {
  it('cambia solo, y solo avisa a la ventana cuando cambió', async () => {
    emit.mockClear();
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_MS * 3);
    expect(emit).not.toHaveBeenCalled();
    status.mockResolvedValue(reading({ attributes: 0x400 }));
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_MS);
    expect(emit).toHaveBeenCalledExactlyOnceWith({ printer: 'POS80', state: 'disconnected', detail: 'Apagada o desconectada', notices: [] });
  });

  it('al abrir la app encuentra lo que quedó en la cola y se puede cancelar', async () => {
    service.stop();
    status.mockResolvedValue(reading({ jobs: 1 }));
    await start();
    expect(service.status().notices[0]).toMatchObject({ kind: 'stuck', detail: expect.stringContaining('una impresión anterior') });
    await service.cancelPending();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('una revisión que empezó antes de imprimir no confunde el trabajo nuevo con uno atorado', async () => {
    let finish = (_: QueueReading) => {};
    status.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_MS);
    await service.print(job('Pedido 1'));
    finish(reading({ jobs: 1 }));
    await flush();
    expect(service.status().notices).toEqual([]);
  });

  it('al cerrar la app, una revisión en curso ya no lee la base', async () => {
    let finish = (_: QueueReading) => {};
    status.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const check = service.check();
    service.stop();
    t.sqlite.close();
    finish(reading());
    await expect(check).resolves.toBeUndefined();
  });
});

describe('elegir la impresora', () => {
  it('se guarda con su registro en la bitácora y se revisa de inmediato', async () => {
    status.mockClear();
    expect(await service.select('Otra')).toMatchObject({ printer: 'Otra', state: 'ready' });
    expect(status).toHaveBeenCalledExactlyOnceWith('Otra');
    expect(t.db.select().from(auditLog).all()).toEqual([
      expect.objectContaining({ action: 'impresora.elegida', operatorId: 'op-1', data: { impresora: 'Otra', anterior: 'POS80' } }),
    ]);
  });

  it('solo una que esté instalada', async () => {
    await expect(service.select('Inventada')).rejects.toMatchObject({ code: 'NO_ENCONTRADO' });
    expect(getSetting(t.db, 'printer_name')).toBe('POS80');
  });
});

it('el pedido de ejemplo no escribe nada en la base', async () => {
  const before = t.sqlite.prepare('SELECT total_changes() AS n').get();
  expect(await service.printSample()).toMatchObject({ result: 'printed' });
  expect(t.sqlite.prepare('SELECT total_changes() AS n').get()).toEqual(before);
  expect(log.info).toHaveBeenCalledWith(expect.stringMatching(/^\[impresión\] Prueba 1 \(ticket y cocina\) resultado=printed /));
});
