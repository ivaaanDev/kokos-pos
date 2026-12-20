// La cola de la caja con una impresora de mentira y el reloj detenido. La cola de Windows real se prueba en raw-print.test.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrinterStatus } from '@pos/contracts';
import { auditLog, orderPrints, orders } from '../db/schema';
import { OPEN_DRAWER } from '../devices/escpos';
import { WATCH_MS } from '../devices/raw-print';
import { PrintError } from '../devices/print-error';
import type { PrintDriver, PrintJob, QueueReading, SendResult } from '../devices/printer';
import { DRAWER_MAX_WAIT_MS, IDLE_CHECK_MS, PrintingService, STUCK_CHECK_MS } from './printing';
import { getSetting, setSetting } from './settings';
import { requireStation } from './station';
import { openTestDb, seedBranch, type TestDb } from './test-db';

const reading = (patch: Partial<QueueReading> = {}): QueueReading => ({ jobs: 0, jobStatus: 0, printerStatus: 0, attributes: 0, ms: 100, ...patch });
const PRINTED: SendResult = { result: 'printed', reading: reading() };
const STUCK: SendResult = { result: 'stuck', reading: reading({ jobs: 1, printerStatus: 0x10 }) };
const job = (label: string, patch: Partial<PrintJob> = {}): PrintJob => ({ label, ticket: null, kitchen: [{ text: label }], drawer: false, order: null, ...patch });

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
    expect(send).toHaveBeenCalledExactlyOnceWith('POS80', expect.any(Buffer), 'Pedido 1');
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

  it.each([[13_000, true], [14_500, false]])('si esperó %i ms, ¿abre el cajón? %s', async (waitedMs, opens) => {
    await service.print(job('Pedido 1'));
    const second = service.print(job('Pedido 2', { drawer: true }));
    await vi.advanceTimersByTimeAsync(waitedMs);
    status.mockResolvedValue(reading());
    await service.check();
    expect(await second).toMatchObject({ result: 'printed' });
    expect(send.mock.calls[1]![1].includes(OPEN_DRAWER)).toBe(opens);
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

it('el cajón espera más que la vigilancia del trabajo anterior', () => {
  expect(DRAWER_MAX_WAIT_MS).toBeGreaterThan(WATCH_MS);
});

describe('qué papeles salieron', () => {
  const PEDIDO = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff';
  const papers = (patch: Partial<PrintJob> = {}) => job('Pedido 7', { order: { id: PEDIDO, isReprint: false }, ...patch });
  const rows = () => t.db.select().from(orderPrints).all();
  const kitchen = () => service.kitchenState(PEDIDO);
  const restart = async () => { service.stop(); await start(); };

  beforeEach(() => {
    const at = '2026-12-18T12:00:00.000Z';
    t.db.insert(orders).values({ id: PEDIDO, ...requireStation(t.db), folio: 7, businessDate: '2026-12-18', operatorId: 'op-1', serviceType: 'pickup', customerName: 'Mostrador', createdAt: at, updatedAt: at }).run();
  });

  it('se anota antes de mandarlo y se resuelve al salir', async () => {
    expect(kitchen()).toBe('never');
    let finish = (_: SendResult) => {};
    send.mockImplementationOnce(() => {
      expect(rows()).toMatchObject([{ result: null, resolvedAt: null }, { result: null }]);
      return new Promise((resolve) => { finish = resolve; });
    });
    const printed = service.print(papers({ ticket: [{ text: 'TICKET' }] }));
    await flush();
    expect(kitchen()).toBe('pending');
    finish(PRINTED);
    await printed;
    expect(rows()).toMatchObject([
      { orderId: PEDIDO, ...requireStation(t.db), paper: 'ticket', isReprint: false, result: 'printed', resolvedAt: expect.any(String) },
      { orderId: PEDIDO, paper: 'kitchen', result: 'printed' },
    ]);
    expect(kitchen()).toBe('out');
  });

  it('avisa cada vez que cambia lo que se sabe de cocina, aunque el estado de la impresora sea el mismo', async () => {
    const states: string[] = [];
    service.stop();
    service = new PrintingService({
      db: t.db, session: { current: () => ({ id: 'op-1' }) }, audit: t.audit, log, emit, onOrdersChanged: () => states.push(kitchen()),
      driver: { send, status, cancel }, listPrinters: async () => [],
    });
    service.start();
    await flush();
    await service.print(papers());
    expect(states).toEqual(['pending', 'out']);

    send.mockResolvedValueOnce(STUCK);
    await service.print(papers({ label: 'Pedido 8', order: null }));
    states.length = 0;
    void service.print(papers({ order: { id: PEDIDO, isReprint: true } })); // espera detrás del atorado
    expect(states).toEqual(['pending']);
    await service.cancelPending();
    expect(states.at(-1)).toBe('out');
  });

  it('cancelado con la orden atorada: la orden sale primero y «CANCELADO» detrás', async () => {
    send.mockResolvedValueOnce(STUCK);
    await service.print(papers());
    void service.print(papers({ label: 'Pedido 7 CANCELADO', kitchen: [{ text: 'Pedido 7 CANCELADO' }] }));
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(STUCK_CHECK_MS); // la impresora volvió y la cola quedó vacía
    expect(send.mock.calls.map(([, bytes]) => bytes.toString('latin1').includes('CANCELADO'))).toEqual([false, true]);
  });

  it('solo el ticket no cuenta como cocina, y un trabajo que solo abre el cajón no deja nada', async () => {
    await service.print(papers({ kitchen: null, drawer: true }));
    expect(rows()).toEqual([]);
    await service.print(papers({ kitchen: null, ticket: [{ text: 'TICKET' }] }));
    expect(kitchen()).toBe('never');
  });

  it.each<[string, () => void, 'failed' | 'cancelled']>([
    ['falló sin llegar a la cola', () => send.mockRejectedValueOnce(new PrintError('salida 101722', 'No se pudo abrir.')), 'failed'],
    ['lo cancelaron desde Windows', () => send.mockResolvedValueOnce({ result: 'cancelled', reading: reading() }), 'cancelled'],
  ])('%s: no salió', async (_name, arrange, result) => {
    arrange();
    await service.print(papers());
    expect(rows()).toMatchObject([{ result }]);
    expect(kitchen()).toBe('never');
  });

  it('si PowerShell no respondió y la cola está vacía, no se sabe: cuenta como que salió', async () => {
    send.mockRejectedValueOnce(new PrintError('tiempo', 'No respondió.', true));
    await service.print(papers());
    expect(kitchen()).toBe('pending');
    await vi.advanceTimersByTimeAsync(STUCK_CHECK_MS);
    expect(rows()).toMatchObject([{ result: 'unknown' }]);
    expect(kitchen()).toBe('out');
  });

  it('si no se puede anotar, se imprime igual y va al log', async () => {
    expect(await service.print(papers({ order: { id: 'no-existe', isReprint: false } }))).toMatchObject({ result: 'printed' });
    expect(log.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('no se pudo anotar el envío'), expect.any(Error));
  });

  describe('atorada', () => {
    beforeEach(() => {
      send.mockResolvedValueOnce(STUCK);
      status.mockResolvedValue(reading({ jobs: 1 }));
    });

    it('lo que espera en la caja está en espera, pero todavía no se anota', async () => {
      await service.print(job('Pedido 1'));
      void service.print(papers());
      expect(kitchen()).toBe('pending');
      expect(rows()).toEqual([]);
      await service.cancelPending();
      expect(kitchen()).toBe('never');
    });

    it('al componerse sola queda como impresa', async () => {
      await service.print(papers());
      expect(kitchen()).toBe('pending');
      status.mockResolvedValue(reading());
      await vi.advanceTimersByTimeAsync(STUCK_CHECK_MS);
      expect(rows()).toMatchObject([{ result: 'printed' }]);
    });

    it.each<[string, () => void, string]>([
      ['se canceló', () => cancel.mockResolvedValue({ found: 1, gone: true }), 'cancelled'],
      ['salió justo antes de cancelar', () => cancel.mockResolvedValue({ found: 0, gone: true }), 'printed'],
      ['no se pudo cancelar', () => cancel.mockRejectedValue(new PrintError('salida 1000005', 'No se dejó.')), 'unknown'],
    ])('%s', async (_name, arrange, result) => {
      arrange();
      await service.print(papers());
      await service.cancelPending();
      expect(rows()).toMatchObject([{ result }]);
    });

    it('si Windows sigue borrando, queda cancelada desde ahora, y en espera hasta que termine', async () => {
      cancel.mockResolvedValue({ found: 1, gone: false });
      await service.print(papers());
      await service.cancelPending();
      expect(rows()).toMatchObject([{ result: 'cancelled' }]);
      expect(kitchen()).toBe('pending');
      status.mockResolvedValue(reading());
      await vi.advanceTimersByTimeAsync(STUCK_CHECK_MS);
      expect(rows()).toMatchObject([{ result: 'cancelled' }]);
      expect(kitchen()).toBe('never');
    });

    it('al reabrir, si sigue en la cola, el aviso dice qué pedido es y se resuelve cuando sale', async () => {
      await service.print(papers());
      await restart();
      expect(service.status().notices[0]?.detail).toContain('No ha salido: Pedido 7 (cocina).');
      expect(kitchen()).toBe('pending');
      status.mockResolvedValue(reading());
      await vi.advanceTimersByTimeAsync(STUCK_CHECK_MS);
      expect(rows()).toMatchObject([{ result: 'printed' }]);
    });

    it('al reabrir, si ya no está en la cola, no se sabe: cuenta como que salió', async () => {
      await service.print(papers());
      status.mockResolvedValue(reading());
      await restart();
      expect(rows()).toMatchObject([{ result: 'unknown' }]);
      expect(kitchen()).toBe('out');
    });

    it('al reabrir sin poder leer la cola, sigue pendiente; al cambiar de impresora ya no se sabe', async () => {
      await service.print(papers());
      status.mockRejectedValue(new PrintError('tiempo', 'No respondió.'));
      await restart();
      expect(kitchen()).toBe('pending');
      await service.select('Otra');
      expect(rows()).toMatchObject([{ result: 'unknown' }]);
    });

    it('lo que esperaba en la caja al cerrarse nunca se mandó: no ha salido', async () => {
      await service.print(job('Pedido 1'));
      void service.print(papers());
      await restart();
      expect(kitchen()).toBe('never');
    });
  });
});
