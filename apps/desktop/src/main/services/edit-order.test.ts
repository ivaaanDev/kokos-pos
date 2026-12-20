// Editar un pedido guardado (E2b), sobre una base real. Lo que sale en papel se prueba en sale.test.ts y receipt.test.ts.

import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { orderBalance, orderStatus, orderTotal, type Order, type PaymentMethod } from '@pos/core';
import type { CurrentOperator, UpdateInput } from '@pos/contracts';
import { openDatabase } from '../db';
import { auditLog, deliveryZones, modifiers, orderItemModifiers, orderItems, orderPrints, orders, payments, products } from '../db/schema';
import { toCurrentOperator } from './auth';
import { OrderService, type OrderInput, type PaymentInput } from './orders';
import { kitchenStateOf } from './prints';
import type { Station } from './station';
import {
  MIGRATIONS, migrationsUpTo, openTestDb, removeDir, seedBranch, seedCash, seedCategory, seedGroup, seedModifier, seedOperator, seedProduct, seedZone, type TestDb,
} from './test-db';

const uuid = () => crypto.randomUUID();
const CONFLICTO = expect.objectContaining({ code: 'CONFLICTO' });
const VALIDACION = expect.objectContaining({ code: 'VALIDACION' });
const ENTREGA = '2026-12-19T20:30:00.000Z';

let t: TestDb;
let station: Station;
let service: OrderService;
let actor: CurrentOperator;
let clock: number;
let pizza: string;
let refresco: string;
let jamon: string;
let queso: string;
let centro: string;

type Asked = UpdateInput['order'];
const pay = (method: PaymentMethod, amountCents: number): PaymentInput => ({ id: uuid(), method, amountCents });
const create = (patch: Partial<OrderInput> = {}): Order =>
  service.create({ id: uuid(), serviceType: 'dine_in', customerName: 'Mesa 3', items: [{ productId: pizza, quantity: 2, modifierIds: [jamon, queso] }], payments: [], ...patch }).order;
const asked = (order: Order): Asked => ({
  id: order.id, serviceType: order.serviceType, customerName: order.customerName, zoneId: order.lines.find((l) => l.kind === 'delivery')?.zoneId,
  deliveryAddress: order.deliveryAddress ?? undefined, note: order.note ?? undefined, scheduledFor: order.scheduledFor ?? undefined,
  items: order.lines.flatMap((l) => (l.kind === 'product' ? [{ id: l.id, productId: l.productId, quantity: l.quantity, modifierIds: l.modifiers.map((m) => m.modifierId), note: l.note ?? undefined }] : [])),
});
const editing = (id: string, change: (order: Asked) => Partial<Asked> = () => ({}), extra: Partial<UpdateInput> = {}): UpdateInput => {
  const { order, version } = service.getVersioned(id);
  const before = asked(order);
  return { version, order: { ...before, ...change(before) }, payment: null, refund: null, ...extra };
};
const newItem = (productId: string, quantity = 1) => ({ id: uuid(), productId, quantity, modifierIds: [] });
const charging = (list: PaymentInput[], patch = {}) => ({ payments: list, paysInFull: true, markDelivered: false, printTicket: true, ...patch });
const amounts = (order: Order) => order.lines.map((l) => [l.name, l.quantity, l.amountCents]);
const everything = () => ({
  orders: t.db.select().from(orders).all(), items: t.db.select().from(orderItems).all(), options: t.db.select().from(orderItemModifiers).all(),
  payments: t.db.select().from(payments).all(), audit: t.db.select().from(auditLog).all().length,
});
const audited = (action: string) => t.db.select().from(auditLog).all().filter((row) => row.action === action);

beforeEach(async () => {
  t = openTestDb();
  station = seedBranch(t.db);
  seedCash(t.db);
  actor = toCurrentOperator(await seedOperator(t.db, { name: 'Rosa', role: 'admin' }));
  clock = Date.parse('2026-12-14T23:40:00.000Z');
  service = new OrderService(t.db, { current: () => actor }, () => (clock += 1000));
  const pizzas = seedCategory(t.db, { name: 'Pizzas' }).id;
  pizza = seedProduct(t.db, { categoryId: pizzas, name: 'Pizza', priceCents: 20000, chargesDelivery: true, freeSpecialties: 1, extraSpecialtyPriceCents: 3000 }).id;
  refresco = seedProduct(t.db, { categoryId: seedCategory(t.db, { name: 'Bebidas' }).id, name: 'Refresco', priceCents: 5000 }).id;
  jamon = seedModifier(t.db, { groupId: seedGroup(t.db, { categoryId: pizzas, name: 'Especialidades', isSpecialty: true }).id, name: 'Jamón' }).id;
  queso = seedModifier(t.db, { groupId: seedGroup(t.db, { categoryId: pizzas, name: 'Extras' }).id, name: 'Queso', priceCents: 1000 }).id;
  centro = seedZone(t.db, { branchId: station.branchId, name: 'Centro', costCents: 2500, chargeMode: 'per_item' }).id;
});
afterEach(() => t.cleanup());

describe('agregar, quitar y cambiar', () => {
  it('guarda el pedido nuevo con su folio, y la bitácora dice qué cambió sin los datos del cliente', () => {
    const mesa = create();
    const { order, before, isNew } = service.update(editing(mesa.id, (o) => ({ items: [{ ...o.items[0]!, quantity: 1 }, newItem(refresco, 2)], note: 'secreta' })));
    expect(isNew).toBe(true);
    expect(before).toEqual(mesa);
    expect(amounts(order)).toEqual([['Pizza', 1, 21000], ['Refresco', 2, 10000]]);
    expect(order).toMatchObject({ folio: mesa.folio, kitchenRevision: 1, note: 'secreta', createdAt: mesa.createdAt });
    expect(order.lines[0]!.id).toBe(mesa.lines[0]!.id);
    const [entry] = audited('pedido.editado');
    expect(entry!.data).toEqual({ folio: 1, total: 31000, anterior: 42000, agregado: ['2 x Refresco'], quitado: ['1 x Pizza'], datos: ['note'] });
    expect(t.db.select().from(orderItems).all().every((row) => row.branchId === station.branchId && row.deviceId === station.deviceId)).toBe(true);
  });

  it('sin cambios no escribe nada', () => {
    const { id } = create();
    const before = everything();
    expect(service.update(editing(id)).isNew).toBe(false);
    expect(everything()).toEqual(before);
  });

  it('repetir la misma petición responde lo guardado, sin escribir otra vez', () => {
    const { id } = create();
    const request = editing(id, (o) => ({ items: [...o.items, newItem(refresco)] }), { payment: charging([pay('card', 47000)]) });
    const first = service.update(request);
    expect(orderStatus(first.order)).toBe('closed');
    const before = everything();
    expect(service.update(request)).toMatchObject({ isNew: false, order: first.order });
    expect(everything()).toEqual(before);
  });
});

describe('precios', () => {
  const pricier = () => {
    t.db.update(products).set({ priceCents: 99900, extraSpecialtyPriceCents: 99900, active: false }).where(eq(products.id, pizza)).run();
    t.db.update(modifiers).set({ priceCents: 99900, active: false }).where(eq(modifiers.id, queso)).run();
    t.db.update(products).set({ priceCents: 6000 }).where(eq(products.id, refresco)).run();
  };

  it('un renglón guardado conserva los suyos con otra cantidad, aunque el producto ya esté desactivado; lo nuevo usa el de hoy', () => {
    const { id } = create({ items: [{ productId: pizza, quantity: 2, modifierIds: [jamon, queso] }, { productId: refresco, quantity: 1, modifierIds: [] }] });
    pricier();
    const { order } = service.update(editing(id, (o) => ({ items: [{ ...o.items[0]!, quantity: 3 }, o.items[1]!, newItem(refresco)] })));
    expect(amounts(order)).toEqual([['Pizza', 3, 63000], ['Refresco', 1, 5000], ['Refresco', 1, 6000]]);
  });

  it('una opción nueva en un renglón guardado usa el precio de hoy; las que ya tenía, el suyo', () => {
    const { id } = create();
    const orilla = seedModifier(t.db, { groupId: t.db.select().from(modifiers).where(eq(modifiers.id, queso)).get()!.groupId, name: 'Orilla', priceCents: 2000 }).id;
    t.db.update(modifiers).set({ priceCents: 99900 }).where(eq(modifiers.id, queso)).run();
    const { order } = service.update(editing(id, (o) => ({ items: [{ ...o.items[0]!, modifierIds: [jamon, queso, orilla] }] })));
    expect(amounts(order)).toEqual([['Pizza', 2, 46000]]);
  });

  it('la zona conserva su costo si no se cambia, aunque hoy cueste otra cosa o esté desactivada', () => {
    const { id } = create({ serviceType: 'delivery', zoneId: centro });
    t.db.update(deliveryZones).set({ costCents: 99900, active: false }).where(eq(deliveryZones.id, centro)).run();
    const { order } = service.update(editing(id, (o) => ({ items: [{ ...o.items[0]!, quantity: 1 }] })));
    expect(order.lines.at(-1)).toMatchObject({ kind: 'delivery', unitPriceCents: 2500, amountCents: 2500 });
    const norte = seedZone(t.db, { branchId: station.branchId, name: 'Norte', costCents: 7000 }).id;
    expect(service.update(editing(id, () => ({ zoneId: norte }))).order.lines.at(-1)).toMatchObject({ name: 'Norte', amountCents: 7000 });
  });
});

describe('lo que se rechaza no deja rastro', () => {
  const rejects = (request: UpdateInput, error: unknown) => {
    const before = everything();
    expect(() => service.update(request)).toThrow(error as Error);
    expect(everything()).toEqual(before);
  };

  it('una versión vieja: alguien cobró mientras se editaba', () => {
    const { id } = create();
    const request = editing(id, (o) => ({ items: [...o.items, newItem(refresco)] }));
    service.collect({ id, payments: [pay('cash', 10000)], paysInFull: false, markDelivered: false });
    rejects(request, CONFLICTO);
  });

  it('uno cerrado o cancelado', () => {
    const paid = create();
    service.collect({ id: paid.id, payments: [pay('cash', 42000)], paysInFull: true, markDelivered: false });
    rejects(editing(paid.id, () => ({ note: 'x' })), CONFLICTO);
    const gone = create();
    service.cancel({ id: gone.id, reason: 'x', refunds: [] });
    rejects(editing(gone.id, () => ({ note: 'x' })), CONFLICTO);
  });

  it('sin renglones, repetidos, de otro pedido, con otro producto o uno desactivado', () => {
    const other = create();
    const { id } = create();
    rejects(editing(id, () => ({ items: [] })), VALIDACION);
    rejects(editing(id, (o) => ({ items: [o.items[0]!, o.items[0]!] })), VALIDACION);
    rejects(editing(id, () => ({ items: [{ ...newItem(refresco), id: other.lines[0]!.id }] })), CONFLICTO);
    rejects(editing(id, (o) => ({ items: [{ ...o.items[0]!, productId: refresco, modifierIds: [] }] })), VALIDACION);
    t.db.update(products).set({ active: false }).where(eq(products.id, refresco)).run();
    rejects(editing(id, (o) => ({ items: [...o.items, newItem(refresco)] })), CONFLICTO);
  });

  it('una mesa sin nombre que queda por cobrar', () => {
    rejects(editing(create().id, () => ({ customerName: ' ' })), VALIDACION);
  });

  it('si el cobro no cubre el total de main, tampoco se guarda la edición', () => {
    const { id } = create();
    rejects(editing(id, (o) => ({ items: [...o.items, newItem(refresco)] }), { payment: charging([pay('card', 42000)]) }), CONFLICTO);
  });

  it('cobrar sin permiso para cobrar', () => {
    const { id } = create();
    actor = { ...actor, role: 'personal', permissions: ['comanda.crear'] };
    rejects(editing(id, () => ({ note: 'x' }), { payment: charging([pay('card', 42000)]) }), expect.objectContaining({ code: 'SIN_PERMISO' }));
    expect(service.update(editing(id, () => ({ note: 'x' }))).isNew).toBe(true);
  });
});

describe('encargos', () => {
  it('uno atrasado conserva su entrega si no se toca; a otra hora que ya pasó, no', () => {
    const { id } = create({ serviceType: 'pickup', scheduledFor: ENTREGA });
    clock = Date.parse('2026-12-20T18:00:00.000Z');
    expect(service.update(editing(id, (o) => ({ items: [...o.items, newItem(refresco)] }))).order.scheduledFor).toBe(ENTREGA);
    expect(() => service.update(editing(id, () => ({ scheduledFor: '2026-12-19T21:00:00.000Z' })))).toThrow(VALIDACION);
  });

  it('una comanda que pasa a encargo sin anticipo avisa y queda en la bitácora', () => {
    const { id } = create({ serviceType: 'pickup' });
    expect(service.update(editing(id, () => ({ scheduledFor: ENTREGA }))).missingDepositCents).toBe(10000);
    expect(audited('anticipo.menosDelMinimo')).toHaveLength(1);
  });

  it('se edita, se cobra y se entrega en un paso', () => {
    const { id } = create({ serviceType: 'pickup', scheduledFor: ENTREGA });
    const { order } = service.update(editing(id, (o) => ({ items: [...o.items, newItem(refresco)] }), { payment: charging([pay('card', 47000)], { markDelivered: true }) }));
    expect(orderStatus(order)).toBe('closed');
  });
});

describe('editar por debajo de lo pagado', () => {
  /** $420.00 pagados con tarjeta y efectivo; se quita una pizza: sobran $210.00. */
  const paid = () => {
    const order = create({ serviceType: 'pickup', scheduledFor: ENTREGA });
    const list = [pay('card', 32000), pay('cash', 10000)];
    service.collect({ id: order.id, payments: list, paysInFull: true, markDelivered: false });
    return { id: order.id, card: list[0]!.id, cash: list[1]!.id };
  };
  const one = (o: Asked): Partial<Asked> => ({ items: [{ ...o.items[0]!, quantity: 1 }] });
  const back = (paymentId: string, method: PaymentMethod) => ({ id: uuid(), paymentId, method });

  it('devuelve del último pago hacia atrás, por el método elegido, en la misma transacción; repetirlo no devuelve otra vez', () => {
    const { id, card, cash } = paid();
    const request = editing(id, one, { refund: { reason: 'Ya no quiso una', refunds: [back(cash, 'cash'), back(card, 'cash')] } });
    const { order } = service.update(request);
    expect(order.payments.filter((p) => p.kind === 'refund').map((p) => [p.refundOf, p.method, p.amountCents])).toEqual([[cash, 'cash', 10000], [card, 'cash', 11000]]);
    expect(orderBalance(orderTotal(order.lines), order.payments)).toEqual({ paidCents: 21000, balanceCents: 0 });
    expect(audited('pedido.editado')[0]!.data).toMatchObject({ motivo: 'Ya no quiso una', devuelto: 21000 });
    const before = everything();
    expect(service.update(request).isNew).toBe(false);
    expect(() => service.update({ ...request, refund: { reason: 'x', refunds: [back(cash, 'cash'), back(card, 'cash')] } })).toThrow(CONFLICTO);
    expect(everything()).toEqual(before);
  });

  it('sin decir cómo, sin motivo, con otros pagos o sin permiso, no', () => {
    const { id, card, cash } = paid();
    const both = [back(cash, 'cash'), back(card, 'card')];
    const before = everything();
    expect(() => service.update(editing(id, one))).toThrow(CONFLICTO);
    expect(() => service.update(editing(id, one, { refund: { reason: ' ', refunds: both } }))).toThrow(VALIDACION);
    expect(() => service.update(editing(id, one, { refund: { reason: 'x', refunds: [both[0]!] } }))).toThrow(CONFLICTO);
    expect(() => service.update(editing(id, one, { refund: { reason: 'x', refunds: [both[0]!, both[0]!] } }))).toThrow(CONFLICTO);
    expect(() => service.update(editing(id, () => ({ note: 'x' }), { refund: { reason: 'x', refunds: both } }))).toThrow(CONFLICTO);
    // Estaba pagado completo: pide lo mismo que cancelarlo.
    actor = { ...actor, role: 'personal', permissions: ['comanda.crear', 'comanda.cancelar'] };
    expect(() => service.update(editing(id, one, { refund: { reason: 'x', refunds: both } }))).toThrow(expect.objectContaining({ code: 'SIN_PERMISO' }));
    expect(everything()).toEqual(before);
  });
});

describe('lo que cocina sabe del pedido', () => {
  const print = (orderId: string, revision: number, result: 'printed' | 'unknown' | 'failed' | 'cancelled' | null, isChange = false) =>
    t.db.insert(orderPrints).values({
      id: uuid(), orderId, ...station, paper: 'kitchen', isReprint: false, revision, isChange, sentAt: 'x', result, resolvedAt: result === null ? null : 'y',
    }).run();
  const edit = (id: string, n: number) => service.update(editing(id, (o) => ({ items: [{ ...o.items[0]!, quantity: n }] })));
  const state = (id: string) => kitchenStateOf(t.db, id, []);

  it.each(['failed', 'cancelled'] as const)('el papel del cambio %s: le falta, hasta reimprimir la orden completa', (result) => {
    const { id } = create();
    print(id, 0, 'printed');
    expect(state(id)).toBe('out');
    edit(id, 3);
    expect(state(id)).toBe('outdated'); // se perdió al cerrar la app: no hay fila
    print(id, 1, null, true);
    expect(state(id)).toBe('pending');
    t.db.update(orderPrints).set({ result, resolvedAt: 'y' }).where(eq(orderPrints.isChange, true)).run();
    expect(state(id)).toBe('outdated');
    print(id, 1, 'printed');
    expect(state(id)).toBe('out');
  });

  it('un cambio que sí salió no tapa uno anterior que falta', () => {
    const { id } = create();
    print(id, 0, 'unknown');
    edit(id, 3);
    edit(id, 4);
    print(id, 2, 'printed', true);
    expect(state(id)).toBe('outdated');
    print(id, 1, 'printed', true);
    expect(state(id)).toBe('out');
  });

  it('un cambio sin la orden completa no cuenta como orden', () => {
    const { id } = create();
    edit(id, 3);
    print(id, 0, 'failed');
    print(id, 1, 'printed', true);
    expect(state(id)).toBe('never');
  });
});

describe('migración 0007', () => {
  it('se aplica sobre una base de la E2a: los papeles que ya salieron siguen contando', () => {
    const folder = join(t.root, 'e2a');
    const old = openDatabase(join(folder, 'caja.db'), migrationsUpTo(7, t.root), join(folder, 'respaldos'));
    const s = seedBranch(old.db, 'Centro');
    old.sqlite.exec(`
      INSERT INTO orders (id, branch_id, device_id, business_date, folio, service_type, customer_name, operator_id, created_at, updated_at)
        VALUES ('pedido', '${s.branchId}', '${s.deviceId}', '2026-12-18', 1, 'pickup', 'Laura', 'rosa', 'x', 'x');
      INSERT INTO order_prints (id, order_id, branch_id, device_id, paper, is_reprint, sent_at, result, resolved_at)
        VALUES ('papel', 'pedido', '${s.branchId}', '${s.deviceId}', 'kitchen', 0, 'x', 'printed', 'y');`);
    old.sqlite.close();

    const upgraded = openDatabase(join(folder, 'caja.db'), MIGRATIONS, join(folder, 'respaldos'));
    try {
      expect(upgraded.sqlite.pragma('foreign_key_check')).toEqual([]);
      expect(upgraded.db.select().from(orders).all()).toMatchObject([{ id: 'pedido', kitchenRevision: 0 }]);
      expect(upgraded.db.select().from(orderPrints).all()).toMatchObject([{ id: 'papel', revision: 0, isChange: false }]);
      expect(kitchenStateOf(upgraded.db, 'pedido', [])).toBe('out');
    } finally {
      upgraded.sqlite.close();
      removeDir(folder);
    }
  });
});
