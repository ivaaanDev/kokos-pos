// Corregir el método de un pago (E4b) sobre una base real: en la caja abierta, en un corte cerrado y en uno de antes de la E3a.

import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaymentMethod } from '@pos/core';
import type { CorrectMethodInput, CurrentOperator, OrderDetail } from '@pos/contracts';
import { openDatabase } from '../db';
import { auditLog, orders, paymentCorrections, payments } from '../db/schema';
import { toCurrentOperator } from './auth';
import { CashService } from './cash';
import { HistoryService } from './history';
import { OrderService, type PaymentInput } from './orders';
import { MIGRATIONS, migrationsUpTo, openTestDb, removeDir, seedBranch, seedCategory, seedOperator, seedProduct, type TestDb } from './test-db';

const uuid = () => crypto.randomUUID();
const CONFLICTO = expect.objectContaining({ code: 'CONFLICTO' });
const DIA = '2026-12-14';

let t: TestDb;
let service: OrderService;
let cash: CashService;
let history: HistoryService;
let actor: CurrentOperator;
let clock: number;
let pizza: string;
let cajaId: string;
const printer = { configured: true, print: vi.fn(() => Promise.resolve({ result: 'printed' as const, message: '' })), kitchenState: () => 'never' as const };
const log = { error: vi.fn() };

const pay = (method: PaymentMethod, amountCents = 20000, receivedCents?: number): PaymentInput => ({ id: uuid(), method, amountCents, ...(receivedCents === undefined ? {} : { receivedCents }) });
const selling = (payment: PaymentInput, id = uuid()) => ({ id, serviceType: 'pickup' as const, items: [{ productId: pizza, quantity: 1, modifierIds: [] }], payments: [payment] });
/** Un pedido pagado con un solo pago. */
const sell = (payment: PaymentInput) => ({ orderId: service.create(selling(payment)).order.id, paymentId: payment.id });
const correcting = (paymentId: string, from: PaymentMethod, method: PaymentMethod, patch: Partial<CorrectMethodInput> = {}): CorrectMethodInput =>
  ({ id: uuid(), paymentId, from, method, reason: 'Error al capturar', ...patch });
const expected = () => cash.cut()!.cut!.expectedCents;
const close = (countedCents: number) => { cash.count(cajaId); return cash.close({ id: cajaId, countedCents }); };
const rows = () => ({
  payments: t.db.select().from(payments).all(), corrections: t.db.select().from(paymentCorrections).all(), audit: t.db.select().from(auditLog).all().length, orders: t.db.select().from(orders).all(),
});

beforeEach(async () => {
  t = openTestDb();
  seedBranch(t.db);
  actor = toCurrentOperator(await seedOperator(t.db, { name: 'Rosa', role: 'admin' }));
  clock = Date.parse('2026-12-14T18:00:00.000Z');
  const now = () => (clock += 1000);
  const session = { current: () => actor };
  service = new OrderService(t.db, session, now);
  printer.print.mockClear();
  cash = new CashService({ db: t.db, session, orders: service, printer, log, now });
  history = new HistoryService(t.db, (id): OrderDetail => {
    const order = service.get(id);
    return { version: 'x', order, totalCents: 0, paidCents: 0, balanceCents: 0, paymentStatus: 'paid', kitchen: 'never', operators: service.operatorNames(order) };
  });
  pizza = seedProduct(t.db, { categoryId: seedCategory(t.db, { name: 'Pizzas' }).id, name: 'Pizza grande', priceCents: 20000 }).id;
  cajaId = uuid();
  cash.open({ id: cajaId, openingCents: 50000 });
});
afterEach(() => t.cleanup());

describe('en la caja abierta', () => {
  it('de tarjeta a efectivo sube lo esperado; al revés, lo baja y se borra lo recibido', () => {
    const tarjeta = sell(pay('card'));
    expect(expected()).toBe(50000);
    service.correctMethod(correcting(tarjeta.paymentId, 'card', 'cash'));
    expect(expected()).toBe(70000);

    const efectivo = sell(pay('cash', 20000, 50000));
    expect(expected()).toBe(90000);
    const { order } = service.correctMethod(correcting(efectivo.paymentId, 'cash', 'transfer'));
    expect(expected()).toBe(70000);
    expect(order.payments).toMatchObject([{ id: efectivo.paymentId, method: 'transfer', amountCents: 20000, receivedCents: null, operatorId: actor.id }]);
    expect(t.db.select().from(paymentCorrections).all()[1]).toMatchObject({ fromMethod: 'cash', toMethod: 'transfer', fromReceivedCents: 50000, reason: 'Error al capturar', operatorId: actor.id });
    expect(t.db.select().from(auditLog).all().filter((r) => r.action === 'pago.metodoCorregido')[1]).toMatchObject({
      entityId: efectivo.paymentId, operatorId: actor.id, data: { monto: 20000, de: 'cash', a: 'transfer', recibido: 50000, motivo: 'Error al capturar', corte: 'abierto' },
    });
    expect(history.day(DIA)).toMatchObject({ collected: { cash: 20000, card: 0, transfer: 20000 }, correctedAfterCut: 0 });
  });

  it('si ya no hay tanto efectivo, no se corrige y no se escribe nada; sin caja.verEsperado no dice cuánto hay', () => {
    const { paymentId } = sell(pay('cash'));
    cash.moveOut({ id: uuid(), amountCents: 60000, kind: 'retiro', reason: 'Banco' }); // quedan $100.00
    const before = rows();
    expect(() => service.correctMethod(correcting(paymentId, 'cash', 'card'))).toThrow(/debe haber \$100\.00/);
    actor = { ...actor, role: 'personal', permissions: ['venta.metodoPago'] };
    let message = '';
    try { service.correctMethod(correcting(paymentId, 'cash', 'card')); } catch (err) { message = (err as Error).message; }
    expect(message).toMatch(/No hay tanto efectivo/);
    expect(message).not.toContain('100');
    expect(rows()).toEqual(before);
  });

  it('cerrar después deja la foto con el método corregido: nada que avisar', () => {
    const { orderId, paymentId } = sell(pay('card'));
    service.correctMethod(correcting(paymentId, 'card', 'cash'));
    expect(close(70000)).toMatchObject({ differenceCents: 0 });
    expect(history.order(orderId).cash[paymentId]).toMatchObject({ cutMethod: 'cash' });
    expect(history.day(DIA).correctedAfterCut).toBe(0);
  });
});

describe('en un corte cerrado', () => {
  it('no cambia la foto, su papel ni la caja abierta, y Ventas dice la diferencia. No pide caja abierta', () => {
    const { orderId, paymentId } = sell(pay('card'));
    close(50000);
    const foto = cash.historyDetail(cajaId);
    const papel = () => { cash.reprint(cajaId); return JSON.stringify(printer.print.mock.calls.at(-1)); };
    const antes = papel();

    service.correctMethod(correcting(paymentId, 'card', 'cash')); // con la caja cerrada
    expect(cash.historyDetail(cajaId)).toEqual(foto);
    expect(papel()).toBe(antes);
    expect(history.day(DIA)).toMatchObject({ collected: { cash: 20000, card: 0 }, correctedAfterCut: 1 });

    cash.open({ id: uuid(), openingCents: 10000 });
    expect(expected()).toBe(10000);
    service.correctMethod(correcting(paymentId, 'cash', 'transfer', { reason: 'Era transferencia' })); // sin tope: ese efectivo no es de esta caja
    expect(expected()).toBe(10000);
    expect(history.order(orderId)).toMatchObject({
      cash: { [paymentId]: { cutMethod: 'card' } },
      corrections: [{ paymentId, from: 'card', to: 'cash', operatorName: 'Rosa' }, { from: 'cash', to: 'transfer', reason: 'Era transferencia' }],
    });
    expect(history.day(DIA).correctedAfterCut, 'un pago corregido dos veces cuenta una').toBe(1);
    service.correctMethod(correcting(paymentId, 'transfer', 'card'));
    expect(history.day(DIA).correctedAfterCut, 'volvió a como dice el papel').toBe(0);
  });

  it('corregido antes y después del corte: la foto dice el de en medio', () => {
    const { orderId, paymentId } = sell(pay('card'));
    service.correctMethod(correcting(paymentId, 'card', 'cash'));
    close(70000);
    service.correctMethod(correcting(paymentId, 'cash', 'transfer'));
    expect(history.order(orderId).cash[paymentId]).toMatchObject({ cutMethod: 'cash' });
  });
});

describe('lo que no se corrige', () => {
  it('un pago con algo devuelto, ni el reembolso', () => {
    const { orderId, paymentId } = sell(pay('card'));
    const refundId = uuid();
    service.cancel({ id: orderId, reason: 'x', refunds: [{ id: refundId, paymentId, method: 'cash' }] });
    const before = rows();
    expect(() => service.correctMethod(correcting(paymentId, 'card', 'cash'))).toThrow('Ese pago ya tiene un reembolso: no se puede corregir.');
    expect(() => service.correctMethod(correcting(refundId, 'cash', 'card'))).toThrow('Un reembolso no se puede corregir.');
    expect(rows()).toEqual(before);
  });

  it('sin motivo, con el mismo método o de un pago que no existe', () => {
    const { paymentId } = sell(pay('card'));
    const before = rows();
    const invalid = expect.objectContaining({ code: 'VALIDACION' });
    expect(() => service.correctMethod(correcting(paymentId, 'card', 'cash', { reason: '  ' }))).toThrow(invalid);
    expect(() => service.correctMethod(correcting(paymentId, 'card', 'card'))).toThrow(invalid);
    expect(() => service.correctMethod(correcting(uuid(), 'card', 'cash'))).toThrow(expect.objectContaining({ code: 'NO_ENCONTRADO' }));
    expect(rows()).toEqual(before);
  });
});

describe('repetir y chocar', () => {
  it('la misma petición no escribe nada; el mismo UUID con otros datos, CONFLICTO', () => {
    const { paymentId } = sell(pay('card'));
    const input = correcting(paymentId, 'card', 'cash');
    expect(service.correctMethod(input).isNew).toBe(true);
    const before = rows();
    expect(service.correctMethod(input).isNew).toBe(false);
    expect(() => service.correctMethod({ ...input, method: 'transfer' })).toThrow(CONFLICTO);
    expect(rows()).toEqual(before);
  });

  it('dos correcciones a la vez, desde dos conexiones, dejan una sola', () => {
    const { paymentId } = sell(pay('card'));
    const other = openDatabase(join(t.root, 'caja.db'), MIGRATIONS, join(t.root, 'respaldos'));
    try {
      const second = new OrderService(other.db, { current: () => actor }, () => clock);
      service.correctMethod(correcting(paymentId, 'card', 'cash'));
      expect(() => second.correctMethod(correcting(paymentId, 'card', 'transfer'))).toThrow('Ese pago ya se corrigió. Revísalo otra vez.');
    } finally {
      other.sqlite.close();
    }
    expect(rows().corrections).toHaveLength(1);
  });

  it('si la bitácora falla, no queda ni el cambio ni la corrección', () => {
    const { paymentId } = sell(pay('cash', 20000, 50000));
    const before = rows();
    t.sqlite.exec("CREATE TRIGGER sin_bitacora BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'disco lleno'); END");
    expect(() => service.correctMethod(correcting(paymentId, 'cash', 'card'))).toThrow(/disco lleno/);
    expect(rows()).toEqual(before);
  });

  it('reintentar el cobro después de corregirlo no cobra otra vez, y una edición abierta se entera', () => {
    const payment = pay('card');
    const request = selling(payment);
    service.create(request);
    const { version, order } = service.getVersioned(request.id);
    service.correctMethod(correcting(payment.id, 'card', 'cash'));
    expect(() => service.create(request)).toThrow(CONFLICTO);
    expect(service.get(request.id).payments).toHaveLength(1);
    expect(service.getVersioned(order.id).version).not.toBe(version);
  });
});

describe('la base también cuida', () => {
  it('una corrección no se edita ni se borra, y de un pago solo cambia el método', () => {
    const { orderId, paymentId } = sell(pay('card'));
    service.correctMethod(correcting(paymentId, 'card', 'cash'));
    expect(() => t.db.update(paymentCorrections).set({ reason: 'otro' }).run()).toThrow(/no se edita/);
    expect(() => t.db.delete(paymentCorrections).run()).toThrow(/no se borra/);
    for (const patch of [{ amountCents: 1 }, { createdAt: 'x' }, { operatorId: 'x' }, { cashSessionId: null }, { kind: 'refund' as const }]) {
      expect(() => t.db.update(payments).set(patch).run(), JSON.stringify(patch)).toThrow(/solo cambia su método/);
    }
    service.cancel({ id: orderId, reason: 'x', refunds: [{ id: uuid(), paymentId, method: 'cash' }] });
    expect(() => t.sqlite.exec("UPDATE payments SET method = 'card' WHERE kind = 'refund'")).toThrow(/solo cambia su método/);
  });
});

describe('migración 0010', () => {
  it('una base de la E3b conserva sus pagos y su corte, también los de antes de la E3a, y se pueden corregir', () => {
    const folder = join(t.root, 'e3b');
    // Con 8 migraciones entra un pago sin caja; con 10, uno con su corte cerrado.
    const e2b = openDatabase(join(folder, 'caja.db'), migrationsUpTo(8, t.root), join(folder, 'respaldos'));
    const s = seedBranch(e2b.db, 'Centro');
    const order = (id: string, folio: number) => `INSERT INTO orders (id, branch_id, device_id, business_date, folio, service_type, customer_name, operator_id, created_at, updated_at)
      VALUES ('${id}', '${s.branchId}', '${s.deviceId}', '2026-12-18', ${folio}, 'pickup', 'Laura', 'rosa', 'x', 'x');`;
    e2b.sqlite.exec(`${order('viejo', 1)} INSERT INTO payments (id, order_id, branch_id, device_id, kind, method, amount_cents, received_cents, operator_id, created_at)
      VALUES ('sin-caja', 'viejo', '${s.branchId}', '${s.deviceId}', 'payment', 'cash', 20000, 50000, 'rosa', '2026-12-18T18:00:00.000Z');`);
    e2b.sqlite.close();
    const e3b = openDatabase(join(folder, 'caja.db'), migrationsUpTo(10, t.root), join(folder, 'respaldos'));
    e3b.sqlite.exec(`INSERT INTO cash_sessions (id, branch_id, device_id, business_date, opening_cents, opened_by, opened_at)
        VALUES ('caja', '${s.branchId}', '${s.deviceId}', '2026-12-18', 0, 'rosa', '2026-12-18T19:00:00.000Z');
      ${order('nuevo', 2)} INSERT INTO payments (id, order_id, branch_id, device_id, kind, method, amount_cents, cash_session_id, operator_id, created_at)
        VALUES ('con-corte', 'nuevo', '${s.branchId}', '${s.deviceId}', 'payment', 'card', 20000, 'caja', 'rosa', '2026-12-18T20:00:00.000Z');
      UPDATE cash_sessions SET closed_by = 'rosa', closed_at = '2026-12-18T23:00:00.000Z', counted_cents = 0, expected_cents = 0, cut_summary = '{}';`);
    e3b.sqlite.close();

    const now = openDatabase(join(folder, 'caja.db'), MIGRATIONS, join(folder, 'respaldos'));
    try {
      expect(now.sqlite.pragma('foreign_key_check')).toEqual([]);
      expect(now.sqlite.prepare("SELECT count(*) FROM sqlite_master WHERE type = 'trigger'").pluck().get()).toBe(9);
      const old = new OrderService(now.db, { current: () => actor });
      old.correctMethod(correcting('sin-caja', 'cash', 'card'));
      old.correctMethod(correcting('con-corte', 'card', 'cash'));
      expect(now.db.select().from(payments).all()).toMatchObject([{ id: 'sin-caja', method: 'card', receivedCents: null, cashSessionId: null }, { id: 'con-corte', method: 'cash', cashSessionId: 'caja' }]);
      const oldHistory = new HistoryService(now.db, () => { throw new Error('no se usa'); });
      expect(oldHistory.day('2026-12-18')).toMatchObject({ collected: { cash: 20000, card: 20000 }, correctedAfterCut: 1 }); // el que no tiene corte no se cuenta
    } finally {
      now.sqlite.close();
      removeDir(folder);
    }
  });
});
