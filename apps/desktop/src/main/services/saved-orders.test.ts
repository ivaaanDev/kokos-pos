// Lo que le pasa a un pedido ya guardado (E2a): cobrar su saldo, entregarlo, cancelarlo y la lista de abiertos.
// Sobre una base real. Lo que sale en papel se prueba en sale.test.ts.

import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { orderStatus, sumCents, type PaymentMethod } from '@pos/core';
import type { CancelInput, CurrentOperator } from '@pos/contracts';
import { openDatabase } from '../db';
import { auditLog, orders, payments } from '../db/schema';
import { toCurrentOperator } from './auth';
import { cancelRefunds, OrderService, type OrderInput, type PaymentInput } from './orders';
import type { Station } from './station';
import { MIGRATIONS, migrationsUpTo, openTestDb, removeDir, seedBranch, seedCash, seedCategory, seedOperator, seedProduct, seedZone, type TestDb } from './test-db';

const uuid = () => crypto.randomUUID();
const ENTREGA = '2026-12-19T20:30:00.000Z';
const CONFLICTO = expect.objectContaining({ code: 'CONFLICTO' });

let t: TestDb;
let station: Station;
let cashSessionId: string;
let service: OrderService;
let actor: CurrentOperator;
let clock: number;
let pizza: string;
let centro: string;

const pay = (method: PaymentMethod, amountCents: number, id = uuid()): PaymentInput => ({ id, method, amountCents });
const create = (patch: Partial<OrderInput> = {}) =>
  service.create({ id: uuid(), serviceType: 'pickup', items: [{ productId: pizza, quantity: 2, modifierIds: [] }], payments: [], ...patch }).order;
const collect = (id: string, list: PaymentInput[], patch: { paysInFull?: boolean; markDelivered?: boolean } = {}) =>
  service.collect({ id, payments: list, paysInFull: true, markDelivered: false, ...patch });
/** La petición de CancelarDialog: cada pago se devuelve por su método, salvo lo que se diga. */
const cancelling = (id: string, method?: PaymentMethod): CancelInput => ({
  id, reason: 'Lo pidió el cliente',
  refunds: service.get(id).payments.filter((p) => p.kind === 'payment').map((p) => ({ id: uuid(), paymentId: p.id, method: method ?? p.method })),
});
const rows = () => ({ payments: t.db.select().from(payments).all().length, audit: t.db.select().from(auditLog).all().length });
const audited = (action: string) => t.db.select().from(auditLog).all().filter((row) => row.action === action);

beforeEach(async () => {
  t = openTestDb();
  station = seedBranch(t.db);
  cashSessionId = seedCash(t.db);
  actor = toCurrentOperator(await seedOperator(t.db, { name: 'Rosa', role: 'admin' }));
  clock = Date.parse('2026-12-14T23:40:00.000Z');
  service = new OrderService(t.db, { current: () => actor }, () => (clock += 1000));
  pizza = seedProduct(t.db, { categoryId: seedCategory(t.db, { name: 'Pizzas' }).id, name: 'Pizza grande', priceCents: 22000 }).id;
  centro = seedZone(t.db, { branchId: station.branchId, name: 'Centro', costCents: 2500 }).id;
});
afterEach(() => t.cleanup());

describe('cobrar el saldo', () => {
  it('una mesa se paga y se cierra; los pagos llevan sucursal, caja y quién cobró', () => {
    const mesa = create({ serviceType: 'dine_in', customerName: 'Mesa 3' });
    const { order, isNew } = collect(mesa.id, [{ ...pay('cash', 20000), receivedCents: 50000 }, pay('card', 24000)]);
    expect(isNew).toBe(true);
    expect(orderStatus(order)).toBe('closed');
    expect(t.db.select().from(payments).all()).toMatchObject([{ ...station, operatorId: actor.id, receivedCents: 50000 }, { method: 'card' }]);
    expect(audited('pago.registrado')).toHaveLength(2);
  });

  it('en parte, queda abierto con lo que falta', () => {
    const { id } = create();
    expect(orderStatus(collect(id, [pay('card', 10000)], { paysInFull: false }).order)).toBe('open');
    expect(service.listOpen()).toMatchObject([{ id, balanceCents: 34000, paymentStatus: 'partial' }]);
  });

  it('repetir la misma petición no cobra otra vez, aunque ya esté cerrado; con otro importe, CONFLICTO', () => {
    const { id } = create();
    const list = [pay('card', 44000)];
    const first = collect(id, list).order;
    const before = rows();
    expect(collect(id, list)).toEqual({ order: first, isNew: false });
    expect(() => collect(id, [{ ...list[0]!, amountCents: 100 }])).toThrow(CONFLICTO);
    expect(() => collect(id, [pay('card', 44000)])).toThrow('El pedido 1 ya está pagado.');
    expect(rows()).toEqual(before);
  });

  it('si lo que resta cambió, no cobra y dice cuánto es', () => {
    const { id } = create({ payments: [pay('card', 10000)] });
    const before = rows();
    expect(() => collect(id, [pay('cash', 44000)])).toThrow('Lo que resta cambió: ahora es $340.00. Revisa el pago.');
    expect(() => collect(id, [pay('cash', 34000), pay('cash', 1)], { paysInFull: false })).toThrow('El pedido ya está pagado.');
    expect(rows()).toEqual(before);
  });

  it('cobrado y entregado a la vez; con saldo, o sin ser encargo, no', () => {
    const encargo = create({ scheduledFor: ENTREGA });
    expect(() => collect(encargo.id, [pay('card', 100)], { paysInFull: false, markDelivered: true })).toThrow(expect.objectContaining({ code: 'VALIDACION' }));
    expect(() => collect(create().id, [pay('card', 44000)], { markDelivered: true })).toThrow(expect.objectContaining({ code: 'VALIDACION' }));
    expect(orderStatus(collect(encargo.id, [pay('card', 44000)], { markDelivered: true }).order)).toBe('closed');
    expect(audited('encargo.entregado')).toHaveLength(1);
  });

  it('un reintento no vuelve a entregar lo que ya se deshizo', () => {
    const { id } = create({ scheduledFor: ENTREGA });
    const list = [pay('card', 44000)];
    collect(id, list, { markDelivered: true });
    service.setDelivered(id, false);
    expect(collect(id, list, { markDelivered: true })).toMatchObject({ isNew: false, order: { deliveredAt: null } });
  });
});

describe('entregar un encargo', () => {
  it('se entrega y se deshace; repetir cualquiera de las dos no cambia nada', () => {
    const { id } = create({ scheduledFor: ENTREGA, payments: [pay('card', 44000)] });
    const delivered = service.setDelivered(id, true).order;
    expect(orderStatus(delivered)).toBe('closed');
    let before = rows();
    expect(service.setDelivered(id, true)).toEqual({ order: delivered, isNew: false }); // con la misma hora de entrega
    expect(rows()).toEqual(before);

    const undone = service.setDelivered(id, false).order;
    expect(orderStatus(undone)).toBe('open');
    before = rows();
    expect(service.setDelivered(id, false)).toEqual({ order: undone, isNew: false });
    expect(rows()).toEqual(before);
    expect([...audited('encargo.entregado'), ...audited('encargo.entregaDeshecha')]).toHaveLength(2);
  });

  it('con saldo, cancelado o sin ser encargo, no', () => {
    const { id } = create({ scheduledFor: ENTREGA, payments: [pay('card', 10000)] });
    expect(() => service.setDelivered(id, true)).toThrow('Falta cobrar $340.00 antes de entregarlo.');
    service.cancel(cancelling(id));
    expect(() => service.setDelivered(id, true)).toThrow('El pedido 1 ya está cancelado.');
    expect(() => service.setDelivered(create().id, true)).toThrow('Solo un encargo se marca como entregado.');
  });
});

describe('cancelar', () => {
  it('devuelve cada pago por su método o en efectivo, ligado a él, y todo queda en la bitácora', () => {
    const { id } = create({ payments: [pay('card', 20000), pay('transfer', 5000)] });
    const request = cancelling(id);
    request.refunds[1]!.method = 'cash';
    const { order } = service.cancel(request);
    expect(orderStatus(order)).toBe('cancelled');
    expect(order).toMatchObject({ cancelReason: 'Lo pidió el cliente', cancelledAt: expect.any(String) });
    expect(cancelRefunds(order)).toMatchObject([
      { id: request.refunds[0]!.id, method: 'card', amountCents: 20000, refundOf: order.payments[0]!.id },
      { id: request.refunds[1]!.id, method: 'cash', amountCents: 5000, refundOf: order.payments[1]!.id },
    ]);
    expect(t.db.select().from(payments).all().filter((p) => p.kind === 'refund')).toMatchObject([{ ...station, operatorId: actor.id }, { ...station }]);
    expect(audited('pago.reembolsado')).toHaveLength(2);
    expect(audited('pedido.cancelado')).toMatchObject([{ entityId: id, data: { folio: 1, motivo: 'Lo pidió el cliente', total: 44000, devuelto: 25000 } }]);
    expect(service.listOpen()).toEqual([]);
  });

  it('repetir la misma petición responde lo guardado, sin otro reembolso', () => {
    const { id } = create({ payments: [pay('cash', 20000), pay('card', 5000)] });
    const request = cancelling(id);
    const first = service.cancel(request).order;
    const before = rows();
    expect(service.cancel(request)).toEqual({ order: first, isNew: false });
    expect(service.cancel({ ...request, reason: ' Lo pidió el cliente ', refunds: [...request.refunds].reverse() })).toEqual({ order: first, isNew: false });
    expect(rows()).toEqual(before);
  });

  it('sobre uno ya cancelado, con otros ids, otro método u otro motivo, CONFLICTO', () => {
    const { id } = create({ payments: [pay('card', 20000)] });
    const request = cancelling(id);
    service.cancel(request);
    const before = rows();
    const [refund] = request.refunds;
    for (const other of [{ ...request, refunds: [{ ...refund!, id: uuid() }] }, { ...request, refunds: [{ ...refund!, method: 'cash' as const }] }, { ...request, refunds: [] }, { ...request, reason: 'Otro' }]) {
      expect(() => service.cancel(other)).toThrow(CONFLICTO);
    }
    expect(rows()).toEqual(before);
  });

  it('dos cancelaciones desde dos conexiones a la misma base: solo una devuelve', () => {
    const { id } = create({ payments: [pay('cash', 20000)] });
    const other = openDatabase(join(t.root, 'caja.db'), MIGRATIONS, join(t.root, 'respaldos'));
    try {
      // Las dos leyeron el pedido antes de que alguna escribiera.
      const requests = [cancelling(id), cancelling(id)] as const;
      const second = new OrderService(other.db, { current: () => actor }, () => clock);
      service.cancel(requests[0]);
      expect(() => second.cancel(requests[1])).toThrow(CONFLICTO);
    } finally {
      other.sqlite.close();
    }
    expect(service.get(id).payments.filter((p) => p.kind === 'refund')).toMatchObject([{ amountCents: 20000 }]);
  });

  it('con un reembolso anterior devuelve solo lo que queda: nunca más que el pago', () => {
    const { id, payments: [card, cash] } = create({ payments: [pay('card', 20000), pay('cash', 5000)] });
    const at = '2026-12-15T00:00:00.000Z';
    const before = { orderId: id, ...station, cashSessionId, kind: 'refund', operatorId: actor.id, createdAt: at } as const;
    t.db.insert(payments).values([
      { ...before, id: uuid(), method: 'cash', amountCents: 15000, refundOf: card!.id },
      { ...before, id: uuid(), method: 'cash', amountCents: 5000, refundOf: cash!.id },
    ]).run();
    expect(() => service.cancel(cancelling(id))).toThrow('Los pagos de este pedido cambiaron.'); // el de efectivo ya no tiene nada
    service.cancel({ id, reason: 'Error al capturar', refunds: [{ id: uuid(), paymentId: card!.id, method: 'card' }] });
    const refunds = service.get(id).payments.filter((p) => p.kind === 'refund');
    for (const paid of [card!, cash!]) expect(sumCents(refunds.filter((r) => r.refundOf === paid.id).map((r) => r.amountCents))).toBe(paid.amountCents);
  });

  it('lo que se rechaza no deja rastro', () => {
    const { id, payments: [paid] } = create({ payments: [pay('card', 20000)] });
    const refund = { id: uuid(), paymentId: paid!.id, method: 'card' as const };
    const before = rows();
    const attempts: Array<[string, CancelInput]> = [
      ['sin motivo', { id, reason: '   ', refunds: [refund] }],
      ['falta un pago', { id, reason: 'x', refunds: [] }],
      ['un pago que no es de aquí', { id, reason: 'x', refunds: [{ ...refund, paymentId: uuid() }] }],
      ['el mismo pago dos veces', { id, reason: 'x', refunds: [refund, { ...refund, id: uuid() }] }],
      ['otro método que no es efectivo', { id, reason: 'x', refunds: [{ ...refund, method: 'transfer' }] }],
      ['el id de un pago que ya existe', { id, reason: 'x', refunds: [{ ...refund, id: paid!.id }] }],
      ['un pedido que no existe', { id: uuid(), reason: 'x', refunds: [] }],
    ];
    for (const [name, request] of attempts) expect(() => service.cancel(request), name).toThrow();
    expect(rows()).toEqual(before);
    expect(service.get(id).cancelledAt).toBeNull();
  });

  it('abierto pide comanda.cancelar; pagado completo, venta.cancelar', () => {
    const admin = actor;
    const abierto = create({ payments: [pay('card', 100)] });
    const pagado = create({ scheduledFor: ENTREGA, payments: [pay('card', 44000)] });
    const as = (permissions: string[]) => { actor = { ...admin, role: 'personal', permissions }; };
    const denied = expect.objectContaining({ code: 'SIN_PERMISO' });
    as(['comanda.cancelar']);
    expect(() => service.cancel(cancelling(pagado.id))).toThrow(denied);
    service.cancel(cancelling(abierto.id));
    as(['venta.cancelar']);
    expect(() => service.cancel(cancelling(create().id))).toThrow(denied);
    service.cancel(cancelling(pagado.id));
  });
});

describe('pedidos abiertos', () => {
  it('con saldo o sin entregar, del más viejo al más nuevo, con sus importes', () => {
    const mesa = create({ serviceType: 'dine_in', customerName: 'Mesa 3' });
    create({ payments: [pay('cash', 44000)] }); // cerrado
    const domicilio = create({ serviceType: 'delivery', zoneId: centro, payments: [pay('card', 6500)] });
    const encargo = create({ scheduledFor: ENTREGA, payments: [pay('card', 44000)] });
    const entregado = create({ scheduledFor: ENTREGA, payments: [pay('card', 44000)] });
    service.setDelivered(entregado.id, true);
    service.cancel(cancelling(create().id));

    const open = service.listOpen();
    expect(open).toMatchObject([
      { id: mesa.id, folio: 1, customerName: 'Mesa 3', zoneName: null, scheduledFor: null, totalCents: 44000, balanceCents: 44000, paymentStatus: 'unpaid' },
      { id: domicilio.id, serviceType: 'delivery', zoneName: 'Centro', totalCents: 46500, balanceCents: 40000, paymentStatus: 'partial' },
      { id: encargo.id, scheduledFor: ENTREGA, balanceCents: 0, paymentStatus: 'paid' },
    ]);
    // La misma regla de @pos/core.
    const all = t.db.select({ id: orders.id }).from(orders).all();
    expect(all.filter(({ id }) => orderStatus(service.get(id)) === 'open').map(({ id }) => id).sort()).toEqual(open.map(({ id }) => id).sort());
  });

  it('dice quién tomó la orden y quién cobró', async () => {
    const { id } = create();
    const ana = toCurrentOperator(await seedOperator(t.db, { name: 'Ana', role: 'admin' }));
    const rosa = actor;
    actor = ana;
    expect(service.operatorNames(collect(id, [pay('card', 44000)]).order)).toEqual({ [rosa.id]: 'Rosa', [ana.id]: 'Ana' });
  });
});

describe('migración 0006', () => {
  it('se aplica sobre una base de la E1b con pagos: siguen igual y se pueden devolver', () => {
    const folder = join(t.root, 'e1b');
    const old = openDatabase(join(folder, 'caja.db'), migrationsUpTo(6, t.root), join(folder, 'respaldos'));
    const s = seedBranch(old.db, 'Centro');
    old.sqlite.exec(`
      INSERT INTO orders (id, branch_id, device_id, business_date, folio, service_type, customer_name, operator_id, created_at, updated_at)
        VALUES ('pedido', '${s.branchId}', '${s.deviceId}', '2026-12-18', 1, 'pickup', 'Laura', 'rosa', 'x', 'x');
      INSERT INTO payments (id, order_id, branch_id, device_id, kind, method, amount_cents, operator_id, created_at)
        VALUES ('pago', 'pedido', '${s.branchId}', '${s.deviceId}', 'payment', 'card', 20000, 'rosa', 'x');`);
    old.sqlite.close();

    const upgraded = openDatabase(join(folder, 'caja.db'), MIGRATIONS, join(folder, 'respaldos'));
    try {
      expect(upgraded.sqlite.pragma('foreign_key_check')).toEqual([]);
      expect(upgraded.db.select().from(payments).all()).toMatchObject([{ id: 'pago', amountCents: 20000, refundOf: null }]);
      const refund = { orderId: 'pedido', ...s, cashSessionId: seedCash(upgraded.db), kind: 'refund', method: 'cash', amountCents: 20000, operatorId: 'rosa', createdAt: 'y' } as const;
      expect(() => upgraded.db.insert(payments).values({ ...refund, id: 'malo', refundOf: 'otro' }).run(), 'pago que no existe').toThrow();
      upgraded.db.insert(payments).values({ ...refund, id: 'bueno', refundOf: 'pago' }).run();
    } finally {
      upgraded.sqlite.close();
      removeDir(folder);
    }
  });
});
