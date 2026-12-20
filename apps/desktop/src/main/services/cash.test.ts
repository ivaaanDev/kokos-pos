// La caja abierta (E3a) sobre una base real: abrir, entradas y salidas, y a qué caja va cada pago y cada reembolso.
// Parte de corte.test.ts de Mostrador, con las reglas de Koko's.

import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaymentMethod } from '@pos/core';
import type { CancelInput, CurrentOperator } from '@pos/contracts';
import { openDatabase } from '../db';
import { auditLog, cashMovements, cashSessions, orders, payments } from '../db/schema';
import type { PrintJob } from '../devices/printer';
import { toCurrentOperator } from './auth';
import { CashService } from './cash';
import { openCash } from './cash-session';
import { OrderService, type OrderInput } from './orders';
import type { Station } from './station';
import { MIGRATIONS, migrationsUpTo, openTestDb, removeDir, seedBranch, seedCash, seedCategory, seedOperator, seedProduct, type TestDb } from './test-db';

const uuid = () => crypto.randomUUID();
const CONFLICTO = expect.objectContaining({ code: 'CONFLICTO' });
const CERRADA = 'La caja está cerrada.';

let t: TestDb;
let station: Station;
let actor: CurrentOperator;
let clock: number;
let cash: CashService;
let service: OrderService;
let pizza: string;
let jobs: PrintJob[];
const printer = { configured: true, print: vi.fn() };
const log = { error: vi.fn() };
const changed = vi.fn();

const pay = (method: PaymentMethod, amountCents: number) => ({ id: uuid(), method, amountCents });
const create = (patch: Partial<OrderInput> = {}) =>
  service.create({ id: uuid(), serviceType: 'pickup', items: [{ productId: pizza, quantity: 1, modifierIds: [] }], payments: [], ...patch }).order;
const cancelling = (id: string, method?: PaymentMethod): CancelInput => ({
  id, reason: 'Lo pidió el cliente', refunds: service.get(id).payments.map((p) => ({ id: uuid(), paymentId: p.id, method: method ?? p.method })),
});
const open = (openingCents = 50_000, id = uuid()) => { cash.open({ id, openingCents }); return id; };
const gasto = (amountCents: number, patch = {}) => ({ id: uuid(), amountCents, kind: 'gasto' as const, reason: 'Gas', ...patch });
/** Cierra la caja abierta directo en la base: el cierre llega en la E3b. */
const closeNow = () => t.db.update(cashSessions)
  .set({ closedAt: '2026-12-15T05:00:00.000Z', closedBy: actor.id, countedCents: 0, expectedCents: 0, cutSummary: {} }).where(eq(cashSessions.id, openCash(t.db)!.id)).run();
const rows = () => Object.fromEntries(Object.entries({ cashSessions, cashMovements, orders, payments, auditLog }).map(([name, table]) => [name, t.db.select().from(table).all().length]));
const audited = (action: string) => t.db.select().from(auditLog).all().filter((row) => row.action === action);
const asPersonal = (...permissions: string[]) => { actor = { ...actor, role: 'personal', permissions }; };

beforeEach(async () => {
  t = openTestDb();
  station = seedBranch(t.db);
  actor = toCurrentOperator(await seedOperator(t.db, { name: 'Rosa', role: 'admin' }));
  clock = Date.parse('2026-12-14T23:40:00.000Z');
  const session = { current: () => actor };
  const now = () => (clock += 1000);
  service = new OrderService(t.db, session, now);
  jobs = [];
  changed.mockReset();
  log.error.mockReset();
  printer.configured = true;
  printer.print.mockReset().mockImplementation((job: PrintJob) => { jobs.push(job); return Promise.resolve({ result: 'printed', message: '' }); });
  cash = new CashService({ db: t.db, session, orders: service, printer, log, onChanged: changed, now });
  pizza = seedProduct(t.db, { categoryId: seedCategory(t.db, { name: 'Pizzas' }).id, name: 'Pizza', priceCents: 20_000 }).id;
});
afterEach(() => t.cleanup());

describe('abrir la caja', () => {
  it('guarda el fondo con sucursal, caja, quién y el día de la pizzería; abre el cajón y queda en la bitácora', () => {
    expect(cash.status()).toBeNull();
    expect(cash.cut()).toBeNull();
    const id = uuid();
    expect(cash.open({ id, openingCents: 50_000 })).toEqual({ drawer: 'queued' });
    expect(jobs).toEqual([{ label: 'Fondo inicial', ticket: null, kitchen: null, drawer: true, order: null }]);
    expect(t.db.select().from(cashSessions).all()).toMatchObject([{ id, ...station, businessDate: '2026-12-14', openingCents: 50_000, openedBy: actor.id, closedAt: null }]);
    expect(cash.status()).toMatchObject({ id, openedByName: 'Rosa' });
    expect(audited('caja.abierta')).toMatchObject([{ operatorId: actor.id, entityId: id, data: { fondo: 50_000 } }]);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('con $0.00 se abre sin abrir el cajón', () => {
    expect(cash.open({ id: uuid(), openingCents: 0 })).toEqual({ drawer: 'none' });
    expect(jobs).toEqual([]);
    expect(cash.cut()!.cut).toMatchObject({ openingCents: 0, expectedCents: 0 });
  });

  it('repetir la petición no escribe ni abre el cajón otra vez; con otro fondo, CONFLICTO', () => {
    const id = open();
    const before = rows();
    expect(cash.open({ id, openingCents: 50_000 })).toEqual({ drawer: 'none' });
    expect(() => cash.open({ id, openingCents: 1 })).toThrow(CONFLICTO);
    expect(jobs).toHaveLength(1);
    expect(rows()).toEqual(before);
  });

  it('nunca hay dos abiertas, tampoco directo en la base', () => {
    open();
    expect(() => open()).toThrow('La caja ya está abierta.');
    expect(() => seedCash(t.db)).toThrow(/UNIQUE/);
    closeNow();
    open();
    expect(t.db.select().from(cashSessions).all()).toHaveLength(2);
  });

  it('sin impresora lo dice, y una impresora que falla no deshace nada', async () => {
    printer.configured = false;
    expect(cash.open({ id: uuid(), openingCents: 100 })).toEqual({ drawer: 'unconfigured' });
    printer.configured = true;
    printer.print.mockRejectedValue(new Error('rota'));
    expect(cash.moveIn({ id: uuid(), amountCents: 100, reason: 'Cambio' })).toEqual({ drawer: 'queued' });
    await vi.waitFor(() => expect(log.error).toHaveBeenCalled());
    expect(cash.cut()!.cut!.expectedCents).toBe(200);
  });
});

describe('entradas y salidas', () => {
  it('mueven lo esperado, abren el cajón y quedan con su tipo y su motivo', () => {
    const cashSessionId = open();
    expect(cash.moveIn({ id: uuid(), amountCents: 20_000, reason: '  Cambio  ' })).toEqual({ drawer: 'queued' });
    cash.moveOut(gasto(35_000));
    cash.moveOut(gasto(10_000, { kind: 'retiro', reason: 'Lo guardó el dueño' }));
    expect(t.db.select().from(cashMovements).all()).toMatchObject([
      { ...station, cashSessionId, type: 'entrada', kind: null, amountCents: 20_000, reason: 'Cambio', operatorId: actor.id },
      { type: 'salida', kind: 'gasto', amountCents: 35_000, reason: 'Gas' },
      { type: 'salida', kind: 'retiro' },
    ]);
    expect(cash.cut()!.cut).toMatchObject({ inflowsCents: 20_000, outflowsCents: 45_000, expectedCents: 25_000, movements: [{ operatorName: 'Rosa', reason: 'Cambio' }, {}, {}] });
    expect(jobs.map(({ label, drawer }) => [label, drawer])).toEqual([
      ['Fondo inicial', true], ['Entrada de efectivo', true], ['Salida de efectivo', true], ['Salida de efectivo', true],
    ]);
    expect(audited('caja.entrada')).toMatchObject([{ data: { monto: 20_000, motivo: 'Cambio' } }]);
    expect(audited('caja.salida')).toMatchObject([{ data: { monto: 35_000, motivo: 'Gas', tipo: 'gasto' } }, { data: { tipo: 'retiro' } }]);
  });

  it('repetir la petición no duplica ni abre otra vez el cajón, aunque la caja ya se haya cerrado; con otros datos, CONFLICTO', () => {
    open();
    const salida = gasto(1_000);
    cash.moveOut(salida);
    const before = rows();
    for (const other of [{ amountCents: 2_000 }, { reason: 'Luz' }, { kind: 'sueldo' as const }]) expect(() => cash.moveOut({ ...salida, ...other })).toThrow(CONFLICTO);
    expect(() => cash.moveIn({ id: salida.id, amountCents: 1_000, reason: 'Gas' })).toThrow(CONFLICTO);
    closeNow();
    expect(cash.moveOut(salida)).toEqual({ drawer: 'none' });
    expect(rows()).toEqual(before);
    expect(jobs).toHaveLength(2);
  });

  it('con la caja cerrada, o sin tanto efectivo, no escribe nada', () => {
    expect(() => cash.moveOut(gasto(100))).toThrow(CERRADA);
    expect(() => cash.moveIn({ id: uuid(), amountCents: 100, reason: 'Cambio' })).toThrow(CERRADA);
    open(10_000);
    create({ payments: [pay('card', 20_000)] }); // la tarjeta no da efectivo
    const before = rows();
    expect(() => cash.moveOut(gasto(10_001))).toThrow('debe haber $100.00');
    asPersonal('caja.salida');
    expect(() => cash.moveOut(gasto(10_001))).toThrow(/registrado en la caja\. Si alguien/);
    expect(rows()).toEqual(before);
    cash.moveOut(gasto(10_000));
  });

  it('si la bitácora no se puede escribir, tampoco queda el movimiento', () => {
    open();
    t.sqlite.exec('DROP TABLE audit_log');
    expect(() => cash.moveIn({ id: uuid(), amountCents: 100, reason: 'Cambio' })).toThrow();
    expect(t.db.select().from(cashMovements).all()).toEqual([]);
    expect(jobs).toHaveLength(1);
  });
});

describe('pagos y reembolsos', () => {
  it('cerrada, se guarda, se edita, se entrega y se cancela sin dinero; cobrar o devolver no escribe nada', () => {
    const { id } = create();
    const { order, version } = service.getVersioned(id);
    const items = order.lines.flatMap((l) => (l.kind === 'product' ? [{ id: l.id, productId: l.productId, quantity: 2, modifierIds: [] }] : []));
    service.update({ version, order: { id, serviceType: 'pickup', items }, payment: null, refund: null });
    const before = rows();
    expect(() => create({ payments: [pay('card', 20_000)] })).toThrow(CERRADA);
    expect(() => service.collect({ id, payments: [pay('transfer', 40_000)], paysInFull: true, markDelivered: false })).toThrow(CERRADA);
    expect(rows()).toEqual(before);
    service.cancel({ id, reason: 'Error al capturar', refunds: [] });

    open();
    const paid = create({ payments: [pay('card', 20_000)] });
    closeNow();
    const request = cancelling(paid.id);
    expect(() => service.cancel(request)).toThrow(CERRADA);
    expect(service.get(paid.id).cancelledAt).toBeNull();
  });

  it('cada uno queda en la caja abierta en que ocurre, y el reembolso de un pago de otra resta en la de ahora', () => {
    const first = open(0);
    const { id } = create({ payments: [pay('cash', 20_000)] });
    create({ payments: [pay('card', 20_000)] });
    expect(cash.cut()!.cut).toMatchObject({ collected: { cash: 20_000, card: 20_000, transfer: 0 }, netCents: 40_000, expectedCents: 20_000 });
    closeNow();
    const second = open(30_000);
    const request = cancelling(id);
    service.cancel(request);
    expect(t.db.select().from(payments).all().map((p) => [p.kind, p.cashSessionId])).toEqual([['payment', first], ['payment', first], ['refund', second]]);
    expect(cash.cut()!.cut).toMatchObject({ collected: { cash: 0 }, refunded: { cash: 20_000 }, netCents: -20_000, expectedCents: 10_000 });
    closeNow();
    expect(service.cancel(request).isNew, 'repetir responde lo guardado aunque ya esté cerrada').toBe(false);
  });

  it('no se devuelve más efectivo del que hay; con varios pagos, se revisa junto', () => {
    open(15_000);
    const { id } = create({ payments: [pay('card', 10_000), pay('card', 10_000)] });
    const before = rows();
    expect(() => service.cancel(cancelling(id, 'cash'))).toThrow('debe haber $150.00');
    asPersonal('venta.cancelar');
    expect(() => service.cancel(cancelling(id, 'cash'))).toThrow(/registrado en la caja\. Si alguien/);
    expect(rows()).toEqual(before);
    service.cancel(cancelling(id)); // por tarjeta no sale del cajón
  });

  it('editar por debajo de lo pagado también devuelve de la caja abierta', () => {
    const session = open();
    const { id } = create({ items: [{ productId: pizza, quantity: 2, modifierIds: [] }], payments: [pay('cash', 30_000)] });
    const { order, version } = service.getVersioned(id);
    const [line] = order.lines;
    service.update({
      version, payment: null, order: { id, serviceType: 'pickup', items: [{ id: line!.id, productId: pizza, quantity: 1, modifierIds: [] }] },
      refund: { reason: 'Quitó una', refunds: [{ id: uuid(), paymentId: order.payments[0]!.id, method: 'cash' }] },
    });
    expect(t.db.select().from(payments).all()).toMatchObject([{ cashSessionId: session }, { kind: 'refund', amountCents: 10_000, cashSessionId: session }]);
  });
});

describe('por cobrar y corte ciego', () => {
  it('lo que falta por cobrar va aparte: no suma, y un encargo pagado sin entregar no cuenta', () => {
    open(0);
    create();
    create({ payments: [pay('cash', 5_000)] });
    create({ scheduledFor: '2026-12-19T20:30:00.000Z', payments: [pay('card', 20_000)] });
    expect(cash.cut()).toMatchObject({ receivables: { count: 2, amountCents: 35_000 }, cut: { netCents: 25_000, expectedCents: 5_000 } });
  });

  it('sin caja.verEsperado no sale ningún importe', () => {
    open();
    create({ payments: [pay('cash', 5_000)] });
    cash.moveOut(gasto(100));
    asPersonal('caja.corte', 'caja.salida');
    expect(cash.cut()).toEqual({ cut: null, receivables: { count: 1, amountCents: null } });
    expect(Object.keys(cash.status()!).sort()).toEqual(['id', 'openedAt', 'openedByName']);
  });
});

describe('la base también cuida', () => {
  it('los triggers existen (no están en el snapshot de Drizzle)', () => {
    expect(t.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name").pluck().all()).toEqual([
      'cash_movements_no_delete', 'cash_movements_no_update', 'cash_movements_open_session', 'cash_sessions_closed_no_update', 'cash_sessions_no_delete', 'payments_open_session',
    ]);
  });

  it('un movimiento no se edita ni se borra, y una caja cerrada no cambia', () => {
    open();
    cash.moveOut(gasto(100));
    expect(() => t.db.update(cashMovements).set({ amountCents: 1 }).run()).toThrow(/no se edita/);
    expect(() => t.db.delete(cashMovements).run()).toThrow(/no se borra/);
    expect(() => t.db.delete(cashSessions).run()).toThrow(/no se borra/);
    closeNow();
    expect(() => t.db.update(cashSessions).set({ countedCents: 1 }).run()).toThrow(/no cambia/);
  });

  it('un pago o un movimiento nuevo solo entra a la caja abierta de este equipo', () => {
    const { id: orderId } = create();
    const pago = { orderId, ...station, kind: 'payment', method: 'card', amountCents: 100, operatorId: 'rosa', createdAt: 'x' } as const;
    const movimiento = { ...station, type: 'entrada', amountCents: 100, reason: 'x', operatorId: 'rosa', createdAt: 'x' } as const;
    const cerrada = open();
    closeNow();
    const abierta = open();
    expect(() => t.db.insert(payments).values({ ...pago, id: uuid() }).run()).toThrow(/caja abierta/);
    expect(() => t.db.insert(payments).values({ ...pago, id: uuid(), cashSessionId: cerrada }).run()).toThrow(/caja abierta/);
    expect(() => t.db.insert(payments).values({ ...pago, id: uuid(), cashSessionId: abierta, deviceId: 'otra' }).run()).toThrow(/caja abierta/);
    expect(() => t.db.insert(cashMovements).values({ ...movimiento, id: uuid(), cashSessionId: cerrada }).run()).toThrow(/caja abierta/);
    t.db.insert(payments).values({ ...pago, id: uuid(), cashSessionId: abierta }).run();
    t.db.insert(cashMovements).values({ ...movimiento, id: uuid(), cashSessionId: abierta }).run();
  });

  it('importes enteros, tipo solo en salidas y cierre completo o ninguno', () => {
    const cashSessionId = open();
    const base = { ...station, cashSessionId, type: 'salida', kind: 'gasto', amountCents: 100, reason: 'Gas', operatorId: 'rosa', createdAt: 'x' } as const;
    const bad = [{ amountCents: 0 }, { amountCents: 10.5 }, { reason: '' }, { reason: 'x'.repeat(121) }, { kind: null }, { type: 'entrada' as const }];
    for (const patch of bad) expect(() => t.db.insert(cashMovements).values({ ...base, id: uuid(), ...patch }).run(), JSON.stringify(patch)).toThrow(/CHECK/);
    expect(() => t.db.update(cashSessions).set({ closedAt: 'x' }).run()).toThrow(/CHECK/);
    expect(() => t.db.update(cashSessions).set({ openingCents: -1 }).run()).toThrow(/CHECK/);
  });
});

describe('migración 0008', () => {
  it('una base de la E2b conserva sus pagos, que no cuentan en ningún corte, y devolver uno sí va en la caja abierta', () => {
    const folder = join(t.root, 'e2b');
    const old = openDatabase(join(folder, 'caja.db'), migrationsUpTo(8, t.root), join(folder, 'respaldos'));
    const s = seedBranch(old.db, 'Centro');
    old.sqlite.exec(`
      INSERT INTO orders (id, branch_id, device_id, business_date, folio, service_type, customer_name, operator_id, created_at, updated_at)
        VALUES ('pedido', '${s.branchId}', '${s.deviceId}', '2026-12-18', 1, 'pickup', 'Laura', 'rosa', 'x', 'x');
      INSERT INTO order_items (id, order_id, branch_id, device_id, position, kind, product_id, name, quantity, unit_price_cents, amount_cents, charges_delivery, free_specialties, extra_specialty_price_cents)
        VALUES ('renglon', 'pedido', '${s.branchId}', '${s.deviceId}', 0, 'product', 'pizza', 'Pizza', 1, 30000, 30000, 0, 0, 0);
      INSERT INTO payments (id, order_id, branch_id, device_id, kind, method, amount_cents, operator_id, created_at)
        VALUES ('pago', 'pedido', '${s.branchId}', '${s.deviceId}', 'payment', 'cash', 20000, 'rosa', 'x');`);
    old.sqlite.close();

    const upgraded = openDatabase(join(folder, 'caja.db'), MIGRATIONS, join(folder, 'respaldos'));
    try {
      expect(upgraded.sqlite.pragma('foreign_key_check')).toEqual([]);
      expect(upgraded.db.select().from(payments).all()).toMatchObject([{ id: 'pago', amountCents: 20_000, cashSessionId: null }]);
      const session = { current: () => actor };
      const oldOrders = new OrderService(upgraded.db, session);
      const oldCash = new CashService({ db: upgraded.db, session, orders: oldOrders, printer, log });
      oldCash.open({ id: uuid(), openingCents: 25_000 });
      expect(oldCash.cut()).toMatchObject({ cut: { netCents: 0, expectedCents: 25_000 }, receivables: { count: 1, amountCents: 10_000 } });
      oldOrders.cancel({ id: 'pedido', reason: 'x', refunds: [{ id: uuid(), paymentId: 'pago', method: 'cash' }] });
      expect(oldCash.cut()!.cut).toMatchObject({ collected: { cash: 0 }, refunded: { cash: 20_000 }, expectedCents: 5_000 });
    } finally {
      upgraded.sqlite.close();
      removeDir(folder);
    }
  });
});
