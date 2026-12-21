// Ventas sobre una base real: qué pedidos y cuánto dinero tiene un día, la búsqueda en todos los días y el detalle.
// La forma de las pruebas «lista y detalle» es de Mostrador (ventas.test.ts).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { sumCents, type PaymentMethod } from '@pos/core';
import type { CurrentOperator } from '@pos/contracts';
import { cashSessions, payments } from '../db/schema';
import { toCurrentOperator } from './auth';
import { HistoryService, MAX_FOUND } from './history';
import { OrderService, type OrderInput, type PaymentInput } from './orders';
import { recordSend, resolvePrints } from './prints';
import { SaleService } from './sale';
import { openTestDb, seedBranch, seedCash, seedCategory, seedOperator, seedProduct, type TestDb } from './test-db';

const uuid = () => crypto.randomUUID();
/** Una hora de la pizzería. */
const at = (local: string): number => Date.parse(`${local}-06:00`);

let t: TestDb;
let service: OrderService;
let history: HistoryService;
let actor: CurrentOperator;
let clock: number;
let pizza: string;
let cashId: string;

const pay = (method: PaymentMethod, amountCents: number): PaymentInput => ({ id: uuid(), method, amountCents });
const create = (local: string, patch: Partial<OrderInput> = {}) => {
  clock = at(local);
  return service.create({ id: uuid(), serviceType: 'pickup', items: [{ productId: pizza, quantity: 1, modifierIds: [] }], payments: [], ...patch }).order;
};
const collect = (local: string, id: string, list: PaymentInput[]) => {
  clock = at(local);
  return service.collect({ id, payments: list, paysInFull: false, markDelivered: false }).order;
};
const cancel = (local: string, id: string) => {
  clock = at(local);
  return service.cancel({
    id, reason: 'Lo pidió el cliente', refunds: service.get(id).payments.map((p) => ({ id: uuid(), paymentId: p.id, method: p.method })),
  }).order;
};
const ids = (date: string) => history.day(date).orders.map((o) => o.id);

beforeEach(async () => {
  t = openTestDb();
  seedBranch(t.db);
  cashId = seedCash(t.db);
  actor = toCurrentOperator(await seedOperator(t.db, { name: 'Rosa', role: 'admin' }));
  service = new OrderService(t.db, { current: () => actor }, () => clock);
  const sale = new SaleService({
    orders: service, printer: { configured: false, print: () => Promise.reject(new Error('no se usa')), kitchenState: () => 'never' },
    session: { current: () => actor }, audit: t.audit, log: { error: () => undefined },
  });
  history = new HistoryService(t.db, (id) => sale.detail(id));
  pizza = seedProduct(t.db, { categoryId: seedCategory(t.db, { name: 'Pizzas' }).id, name: 'Pizza grande', priceCents: 20000 }).id;
});
afterEach(() => t.cleanup());

describe('un día', () => {
  it('abiertos, cerrados y cancelados, del más nuevo al más viejo', () => {
    const cerrado = create('2026-12-14T10:00', { payments: [pay('cash', 20000)] });
    const abierto = create('2026-12-14T11:00', { serviceType: 'dine_in', customerName: 'Mesa 3' });
    const cancelado = create('2026-12-14T12:00', { payments: [pay('card', 20000)] });
    cancel('2026-12-14T12:30', cancelado.id);
    create('2026-12-13T12:00');
    const day = history.day('2026-12-14');
    expect(day).toMatchObject({
      date: '2026-12-14',
      orders: [
        { id: cancelado.id, cancelledAt: '2026-12-14T18:30:00.000Z', totalCents: 20000 },
        { id: abierto.id, cancelledAt: null, balanceCents: 20000, paymentStatus: 'unpaid' },
        { id: cerrado.id, balanceCents: 0, paymentStatus: 'paid' },
      ],
      collected: { cash: 20000, card: 20000, transfer: 0 }, refunded: { cash: 0, card: 20000, transfer: 0 }, netCents: 20000,
    });
    expect(history.day('2026-12-15')).toMatchObject({ date: '2026-12-15', orders: [], netCents: 0 });
  });

  it('un anticipo cuenta el día en que entró, y ese pedido sale en los dos días', () => {
    const encargo = create('2026-12-14T10:00', { scheduledFor: '2026-12-19T20:30:00.000Z', payments: [pay('transfer', 5000)] });
    collect('2026-12-19T14:30', encargo.id, [pay('cash', 15000)]);
    expect(history.day('2026-12-14')).toMatchObject({ orders: [{ id: encargo.id }], collected: { cash: 0, transfer: 5000 }, netCents: 5000 });
    expect(history.day('2026-12-19')).toMatchObject({ orders: [{ id: encargo.id, businessDate: '2026-12-14' }], collected: { cash: 15000, transfer: 0 }, netCents: 15000 });
    expect(ids('2026-12-16')).toEqual([]);
  });

  it('el día cambia a medianoche en la pizzería, aunque la caja siga abierta', () => {
    const { id } = create('2026-12-14T23:50');
    collect('2026-12-14T23:59', id, [pay('cash', 100)]);
    collect('2026-12-15T00:00', id, [pay('cash', 200)]);
    expect(history.day('2026-12-14').netCents).toBe(100);
    expect(history.day('2026-12-15').netCents).toBe(200);
  });

  it('un reembolso resta el día en que se devolvió: ese día puede quedar en negativo', () => {
    const { id } = create('2026-12-14T10:00', { payments: [pay('cash', 20000)] });
    cancel('2026-12-15T09:00', id);
    expect(history.day('2026-12-14').netCents).toBe(20000);
    expect(history.day('2026-12-15')).toMatchObject({ orders: [{ id }], refunded: { cash: 20000 }, netCents: -20000 });
  });

  it('el dinero cuadra con los pagos de los pedidos de la lista', () => {
    const a = create('2026-12-13T10:00', { payments: [pay('cash', 5000)] });
    collect('2026-12-14T10:00', a.id, [pay('card', 15000)]);
    create('2026-12-14T11:00', { payments: [pay('cash', 12000), pay('transfer', 8000)] });
    cancel('2026-12-14T12:00', a.id);
    const day = history.day('2026-12-14');
    const listed = day.orders.flatMap((o) => service.get(o.id).payments).filter((p) => p.createdAt >= '2026-12-14T06:00:00.000Z' && p.createdAt < '2026-12-15T06:00:00.000Z');
    expect(sumCents(listed.map((p) => (p.kind === 'refund' ? -p.amountCents : p.amountCents)))).toBe(day.netCents);
    expect(day.netCents).toBe(15000 + 20000 - 20000);
  });

  it('una fecha que no existe no pasa', () => {
    expect(() => history.day('2026-02-30')).toThrow(expect.objectContaining({ code: 'VALIDACION' }));
  });
});

describe('buscar', () => {
  it('por nombre o folio, en todos los días y del más nuevo al más viejo', () => {
    const vieja = create('2026-12-10T10:00', { customerName: 'Laura Peña' });
    const otra = create('2026-12-14T10:00', { customerName: 'Beto' });
    const nueva = create('2026-12-14T11:00', { customerName: 'laura' });
    const found = (text: string) => history.search(text).orders.map((o) => o.id);
    expect(found('LAURA')).toEqual([nueva.id, vieja.id]);
    expect(found('pena')).toEqual([vieja.id]);
    expect(found('1')).toEqual([otra.id, vieja.id]); // el folio 1 de cada día
    expect(history.search('nadie')).toEqual({ orders: [], hasMore: false });
  });

  it('manda los más nuevos y dice si hay más', () => {
    for (let i = 0; i <= MAX_FOUND; i += 1) create(`2026-12-14T10:${String(i).padStart(2, '0')}`, { customerName: `Ana ${i}` });
    const { orders, hasMore } = history.search('ana');
    expect(orders).toHaveLength(MAX_FOUND);
    expect(orders[0]!.customerName).toBe(`Ana ${MAX_FOUND}`);
    expect(hasMore).toBe(true);
    expect(history.search('ana 5').hasMore).toBe(false);
  });
});

describe('el detalle', () => {
  it('dice en qué caja entró cada pago: la de un corte cerrado o la abierta', () => {
    const { id, payments: [first] } = create('2026-12-14T10:00', { payments: [pay('cash', 5000)] });
    t.db.update(cashSessions).set({
      closedAt: '2026-12-15T04:00:00.000Z', closedBy: actor.id, countedCents: 0, expectedCents: 0, cutSummary: {} as never,
    }).where(eq(cashSessions.id, cashId)).run();
    seedCash(t.db);
    const second = collect('2026-12-15T10:00', id, [pay('card', 15000)]).payments[1]!;
    expect(history.order(id)).toMatchObject({
      balanceCents: 0, operators: { [actor.id]: 'Rosa' },
      cash: { [first!.id]: { closedAt: '2026-12-15T04:00:00.000Z' }, [second.id]: { closedAt: null } },
    });
  });

  it('un pago de antes de que hubiera cajas da null', () => {
    t.sqlite.exec('DROP TRIGGER payments_open_session'); // como estaba la base antes de la E3a
    const { id } = create('2026-12-14T10:00');
    const old = uuid();
    const { branchId, deviceId } = t.db.select().from(cashSessions).get()!;
    t.db.insert(payments).values({
      id: old, orderId: id, branchId, deviceId, cashSessionId: null, kind: 'payment', method: 'card', amountCents: 100, operatorId: 'x', createdAt: '2026-12-14T17:00:00.000Z',
    }).run();
    expect(history.order(id).cash).toEqual({ [old]: null });
  });

  it('trae los papeles en orden, con cómo acabó cada uno', () => {
    const { id } = create('2026-12-14T10:00');
    const job = { label: 'x', drawer: false, order: { id, isReprint: false, revision: 0 } };
    resolvePrints(t.db, recordSend(t.db, { ...job, ticket: [], kitchen: [] }, '2026-12-14T16:00:00.000Z'), 'printed', '2026-12-14T16:00:01.000Z');
    recordSend(t.db, { ...job, ticket: [], kitchen: null, order: { ...job.order, isReprint: true } }, '2026-12-14T17:00:00.000Z');
    expect(history.order(id).prints).toMatchObject([
      { paper: 'ticket', isReprint: false, result: 'printed' }, { paper: 'kitchen', isReprint: false, result: 'printed' }, { paper: 'ticket', isReprint: true, result: null },
    ]);
    expect(() => history.order(uuid())).toThrow(expect.objectContaining({ code: 'NO_ENCONTRADO' }));
  });
});
