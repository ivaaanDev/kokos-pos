import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { orderBalance, orderStatus, orderTotal, priceItem, type ProductLine } from '@pos/core';
import { openDatabase } from '../db';
import { auditLog, branches, categories, deliveryZones, modifierGroups, modifiers, orderItemModifiers, orderItems, orderPrints, orders, payments, products } from '../db/schema';
import { toCurrentOperator } from './auth';
import { setMinDeposit } from './deposit';
import { OrderService, type OrderInput } from './orders';
import { setSetting } from './settings';
import type { Station } from './station';
import {
  MIGRATIONS, migrationsUpTo, openTestDb, removeDir, seedBranch, seedCash, seedCategory, seedGroup, seedModifier, seedOperator, seedProduct, seedZone, type TestDb,
} from './test-db';

let t: TestDb;
let station: Station;
let cashSessionId: string;
let service: OrderService;
let operatorId: string;
let clock: number;
let grande: string;
let mega: string;
let refresco: string;
let specialties: string[];
let orilla: string;
let groups: { specialties: string; extras: string };
let pizzas: string;
let centro: string;
let fuera: string;

const uuid = () => crypto.randomUUID();
const create = (request: OrderInput) => service.create(request).order;
const input = (patch: Partial<OrderInput> = {}): OrderInput => ({
  id: uuid(), serviceType: 'pickup', items: [{ productId: refresco, quantity: 1, modifierIds: [] }], payments: [], ...patch,
});
const count = () => Object.fromEntries(Object.entries({ orders, orderItems, orderItemModifiers, payments, auditLog }).map(([name, table]) => [name, t.db.select().from(table).all().length]));

beforeEach(async () => {
  t = openTestDb();
  station = seedBranch(t.db);
  cashSessionId = seedCash(t.db);
  const rosa = await seedOperator(t.db, { name: 'Rosa' });
  operatorId = rosa.id;
  clock = Date.parse('2026-12-14T23:40:00.000Z'); // lun 14 dic, 5:40 p. m. en México
  service = new OrderService(t.db, { current: () => toCurrentOperator(rosa) }, () => clock);

  pizzas = seedCategory(t.db, { name: 'Pizzas' }).id;
  const bebidas = seedCategory(t.db, { name: 'Bebidas', emoji: '🥤' }).id;
  grande = seedProduct(t.db, { categoryId: pizzas, name: 'Pizza grande', priceCents: 18000, chargesDelivery: true, freeSpecialties: 3, extraSpecialtyPriceCents: 3000 }).id;
  mega = seedProduct(t.db, { categoryId: pizzas, name: 'Pizza Mega', priceCents: 27000, chargesDelivery: true, freeSpecialties: 3, extraSpecialtyPriceCents: 4000 }).id;
  refresco = seedProduct(t.db, { categoryId: bebidas, name: 'Refresco 2 L', priceCents: 4500 }).id;
  groups = {
    specialties: seedGroup(t.db, { categoryId: pizzas, name: 'Especialidades', isSpecialty: true }).id,
    extras: seedGroup(t.db, { categoryId: pizzas, name: 'Extras' }).id,
  };
  specialties = ['Hawaiana', 'Mexicana', 'Pepperoni', 'Tocino'].map((name) => seedModifier(t.db, { groupId: groups.specialties, name }).id);
  orilla = seedModifier(t.db, { groupId: groups.extras, name: 'Orilla de queso', priceCents: 2000 }).id;
  centro = seedZone(t.db, { branchId: station.branchId, name: 'Centro', costCents: 4000 }).id;
  fuera = seedZone(t.db, { branchId: station.branchId, name: 'Fuera de zona', costCents: 5000, chargeMode: 'per_item' }).id;
});
afterEach(() => t.cleanup());

describe('guardar un pedido', () => {
  it('congela producto, modificadores y zona, y calcula los importes', () => {
    const order = create(input({
      serviceType: 'delivery', zoneId: centro, customerName: '  Laura ', deliveryAddress: ' Hidalgo 14 ', note: '  ',
      items: [
        { productId: grande, quantity: 2, modifierIds: [...specialties, orilla], note: 'bien cocida' },
        { productId: refresco, quantity: 1, modifierIds: [] },
      ],
    }));
    expect(order).toMatchObject({
      ...station, operatorId, folio: 1, businessDate: '2026-12-14', createdAt: '2026-12-14T23:40:00.000Z',
      customerName: 'Laura', deliveryAddress: 'Hidalgo 14', note: null, scheduledFor: null, payments: [],
    });
    expect(order.lines).toMatchObject([
      {
        kind: 'product', productId: grande, name: 'Pizza grande', quantity: 2, unitPriceCents: 18000, amountCents: 46000, note: 'bien cocida',
        chargesDelivery: true, freeSpecialties: 3, extraSpecialtyPriceCents: 3000,
        modifiers: [
          { modifierId: specialties[0], name: 'Hawaiana', isSpecialty: true, priceCents: 0 },
          { name: 'Mexicana', priceCents: 0 },
          { name: 'Pepperoni', priceCents: 0 },
          { name: 'Tocino', isSpecialty: true, priceCents: 3000 },
          { modifierId: orilla, name: 'Orilla de queso', isSpecialty: false, priceCents: 2000 },
        ],
      },
      { kind: 'product', name: 'Refresco 2 L', amountCents: 4500, modifiers: [], note: null },
      { kind: 'delivery', zoneId: centro, name: 'Centro', chargeMode: 'per_trip', quantity: 1, unitPriceCents: 4000, amountCents: 4000 },
    ]);
    expect(orderTotal(order.lines)).toBe(54500);
  });

  it('todo lleva la sucursal y la caja', () => {
    create(input({
      serviceType: 'delivery', zoneId: centro, items: [{ productId: grande, quantity: 1, modifierIds: [orilla] }], payments: [{ id: uuid(), method: 'cash', amountCents: 100 }],
    }));
    for (const table of [orders, orderItems, orderItemModifiers, payments, auditLog]) {
      const rows = t.db.select({ branchId: table.branchId, deviceId: table.deviceId }).from(table).all();
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(row).toEqual(station);
    }
  });

  it('envío por artículo, por pieza: 2 Mega a «Fuera de zona» son $640, en uno o en dos renglones', () => {
    const total = (quantities: number[]) => orderTotal(create(input({
      serviceType: 'delivery', zoneId: fuera, items: quantities.map((quantity) => ({ productId: mega, quantity, modifierIds: [] })),
    })).lines);
    expect(total([1])).toBe(32000);
    expect(total([2])).toBe(64000);
    expect(total([1, 1])).toBe(64000);
  });

  it('una zona por artículo sin nada que cobre envío guarda el renglón en $0.00', () => {
    const order = create(input({ serviceType: 'delivery', zoneId: fuera }));
    expect(order.lines.at(-1)).toMatchObject({ kind: 'delivery', name: 'Fuera de zona', quantity: 0, amountCents: 0 });
  });

  it('sin nombre es «Mostrador»; en comer aquí, el nombre es la mesa', () => {
    expect(create(input()).customerName).toBe('Mostrador');
    expect(create(input({ customerName: '   ' })).customerName).toBe('Mostrador');
    expect(create(input({ serviceType: 'dine_in', customerName: 'Mesa 3' })).customerName).toBe('Mesa 3');
  });

  it('cambiar el catálogo no cambia un pedido guardado, y lo guardado alcanza para recalcularlo', () => {
    const order = create(input({ serviceType: 'delivery', zoneId: centro, items: [{ productId: grande, quantity: 2, modifierIds: [...specialties, orilla] }] }));
    t.db.update(products).set({ name: 'Otra', nameKey: 'otra', priceCents: 99900, freeSpecialties: 0, active: false }).where(eq(products.id, grande)).run();
    t.db.update(modifiers).set({ priceCents: 77700, active: false }).run();
    t.db.update(deliveryZones).set({ costCents: 1, active: false }).run();
    expect(service.get(order.id)).toEqual(order);

    const line = order.lines[0] as ProductLine;
    expect(priceItem({ ...line, priceCents: line.unitPriceCents }, line.modifiers, line.quantity)).toMatchObject({ amountCents: line.amountCents, modifiers: line.modifiers });
  });

  it('un pedido que no existe', () => {
    expect(() => service.get(uuid())).toThrow('Ese pedido no existe.');
  });
});

describe('lo que se rechaza no deja rastro', () => {
  const rejects = (patch: Partial<OrderInput>, message: string) => {
    const before = count();
    expect(() => create(input(patch))).toThrow(message);
    expect(count()).toEqual(before);
  };
  const item = (productId: string, modifierIds: string[] = [], quantity = 1) => ({ items: [{ productId, quantity, modifierIds }] });

  it('pedido vacío y cantidades que no son enteras', () => {
    rejects({ items: [] }, 'El pedido está vacío.');
    for (const quantity of [0, -1, 1.5]) rejects(item(refresco, [], quantity), 'La cantidad debe ser de 1 o más.');
  });

  it('producto o categoría desactivados, o que no existen', () => {
    rejects(item(uuid()), 'Ese producto no existe.');
    t.db.update(products).set({ active: false }).where(eq(products.id, refresco)).run();
    rejects(item(refresco), '«Refresco 2 L» está desactivado.');
    t.db.update(categories).set({ active: false }).where(eq(categories.id, pizzas)).run();
    rejects(item(grande), '«Pizza grande» está desactivado.');
  });

  it('modificadores de otra categoría, repetidos, desactivados o de un grupo desactivado', () => {
    rejects(item(refresco, [orilla]), '«Orilla de queso» no aplica a «Refresco 2 L».');
    rejects(item(grande, [specialties[0]!, specialties[0]!]), '«Pizza grande» tiene una opción repetida.');
    rejects(item(grande, [uuid()]), 'Esa opción no existe.');
    t.db.update(modifiers).set({ active: false }).where(eq(modifiers.id, orilla)).run();
    rejects(item(grande, [orilla]), '«Orilla de queso» está desactivado.');
    t.db.update(modifierGroups).set({ active: false }).where(eq(modifierGroups.id, groups.specialties)).run();
    rejects(item(grande, [specialties[0]!]), '«Hawaiana» está desactivado.');
  });

  it('domicilio sin zona, zona sin domicilio, desactivada o de otra sucursal', () => {
    rejects({ serviceType: 'delivery' }, 'Elige la zona de envío.');
    rejects({ serviceType: 'pickup', zoneId: centro }, 'Solo un pedido a domicilio lleva zona y dirección.');
    rejects({ serviceType: 'dine_in', deliveryAddress: 'Hidalgo 14' }, 'Solo un pedido a domicilio lleva zona y dirección.');
    const norte = uuid();
    t.db.insert(branches).values({ id: norte, name: 'Norte', nameKey: 'norte', createdAt: 'x', updatedAt: 'x' }).run();
    rejects({ serviceType: 'delivery', zoneId: seedZone(t.db, { branchId: norte }).id }, 'Esa zona no existe.');
    t.db.update(deliveryZones).set({ active: false }).where(eq(deliveryZones.id, centro)).run();
    rejects({ serviceType: 'delivery', zoneId: centro }, 'La zona «Centro» está desactivada.');
  });

  it('un encargo con fecha que ya pasó o que no es fecha', () => {
    rejects({ scheduledFor: '2026-12-14T23:40:00.000Z' }, 'La fecha de entrega ya pasó.');
    rejects({ scheduledFor: 'mañana' }, 'La fecha de entrega no es válida.');
  });

  it('un pago inválido, aunque el anterior fuera bueno', () => {
    const cash = { id: uuid(), method: 'cash', amountCents: 2000 } as const;
    rejects({ payments: [cash, { id: uuid(), method: 'card', amountCents: 2501 }] }, 'El pago no puede pasar de lo que resta: $25.00.');
    rejects({ payments: [{ ...cash, receivedCents: 1000 }] }, 'Lo recibido no alcanza para el pago.');
    rejects({ payments: [cash, cash] }, 'Ese pago ya está registrado.');
    // El folio que no se usó no se pierde.
    expect(create(input()).folio).toBe(1);
  });

  it('sin sesión', () => {
    expect(() => new OrderService(t.db, { current: () => null }, () => clock).create(input())).toThrow('Inicia sesión para continuar.');
  });
});

describe('pagos', () => {
  it('guarda de 0 a n, en el orden en que se capturaron, con lo recibido', () => {
    const list = [
      { id: uuid(), method: 'transfer', amountCents: 1000 },
      { id: uuid(), method: 'cash', amountCents: 3000, receivedCents: 5000 },
      { id: uuid(), method: 'card', amountCents: 500 },
    ] as const;
    const order = create(input({ payments: list }));
    expect(order.payments).toEqual(list.map((p) => ({ receivedCents: null, ...p, kind: 'payment', operatorId, createdAt: '2026-12-14T23:40:00.000Z' })));
    expect(orderBalance(orderTotal(order.lines), order.payments)).toEqual({ paidCents: 4500, balanceCents: 0 });
    expect(orderStatus(order)).toBe('closed');
  });

  it('sin pagos queda abierto; un encargo pagado también', () => {
    expect(orderStatus(create(input()))).toBe('open');
    const order = create(input({ scheduledFor: '2026-12-19T14:30:00-06:00', payments: [{ id: uuid(), method: 'card', amountCents: 4500 }] }));
    expect(order.scheduledFor).toBe('2026-12-19T20:30:00.000Z');
    expect(orderStatus(order)).toBe('open');
  });

  it('repetir la misma petición no duplica nada', () => {
    const request = input({ payments: [{ id: uuid(), method: 'cash', amountCents: 4500, receivedCents: 10000 }] });
    const first = create(request);
    const before = count();
    clock += 5000;
    expect(service.create(request)).toEqual({ order: first, isNew: false, missingDepositCents: null });
    expect(count()).toEqual(before);
  });
});

describe('paysInFull: quien cobra quiere dejarlo pagado', () => {
  const card = (amountCents: number) => ({ id: uuid(), method: 'card' as const, amountCents });

  it.each([4400, 4600])('si los pagos suman %i y el total es 4500, CONFLICTO con el total nuevo y sin rastro', (amountCents) => {
    const before = count();
    expect(() => create(input({ payments: [card(amountCents)], paysInFull: true })))
      .toThrow(expect.objectContaining({ code: 'CONFLICTO', message: 'El total cambió: ahora es $45.00. Revisa el pago.' }));
    expect(count()).toEqual(before);
  });

  it('con el total exacto entra, y el reintento se reconoce aunque el precio ya haya cambiado', () => {
    const request = input({ payments: [card(2000), card(2500)], paysInFull: true });
    const first = create(request);
    t.sqlite.prepare('UPDATE products SET price_cents = price_cents + 500').run();
    expect(service.create(request)).toMatchObject({ order: first, isNew: false });
  });
});

describe('el mismo UUID con otro contenido', () => {
  const pago = uuid();
  const base = (): OrderInput => ({
    id: '6f9619ff-8b86-4d01-b42d-00cf4fc964ff', serviceType: 'delivery', zoneId: centro, customerName: 'Laura', deliveryAddress: 'Hidalgo 14', note: 'timbre',
    scheduledFor: '2026-12-19T20:30:00.000Z',
    items: [{ productId: grande, quantity: 1, modifierIds: [specialties[0]!, specialties[1]!], note: 'bien cocida' }],
    payments: [{ id: pago, method: 'cash', amountCents: 10000, receivedCents: 20000 }],
  });
  const item = (patch: Partial<OrderInput['items'][number]>) => ({ items: [{ ...base().items[0]!, ...patch }] });
  const payment = (patch: Partial<OrderInput['payments'][number]>) => ({ payments: [{ ...base().payments[0]!, ...patch }] });

  it.each<[string, () => Partial<OrderInput>]>([
    ['otra entrega', () => ({ serviceType: 'pickup', zoneId: undefined, deliveryAddress: undefined })],
    ['otro nombre', () => ({ customerName: 'Luis' })],
    ['otra zona', () => ({ zoneId: fuera })],
    ['otra dirección', () => ({ deliveryAddress: undefined })],
    ['otra nota', () => ({ note: 'sin timbre' })],
    ['otra hora', () => ({ scheduledFor: '2026-12-19T21:30:00.000Z' })],
    ['sin ser encargo', () => ({ scheduledFor: undefined })],
    ['otro producto', () => item({ productId: mega })],
    ['otra cantidad', () => item({ quantity: 2 })],
    ['otra opción', () => item({ modifierIds: [specialties[0]!, specialties[2]!] })],
    ['las opciones en otro orden', () => item({ modifierIds: [specialties[1]!, specialties[0]!] })],
    ['otra nota de cocina', () => item({ note: undefined })],
    ['un renglón más', () => ({ items: [...base().items, { productId: refresco, quantity: 1, modifierIds: [] }] })],
    ['otro monto', () => payment({ amountCents: 9000 })],
    ['otro método', () => payment({ method: 'card', receivedCents: undefined })],
    ['otro «pagó con»', () => payment({ receivedCents: 50000 })],
    ['otro UUID de pago', () => payment({ id: uuid() })],
    ['sin el pago', () => ({ payments: [] })],
  ])('%s: CONFLICTO, y no cambia nada', (_name, patch) => {
    const first = create(base());
    const before = count();
    expect(() => create({ ...base(), ...patch() })).toThrow(expect.objectContaining({ code: 'CONFLICTO', message: 'Este pedido ya está guardado con el folio 1. Vacíalo para empezar otro.' }));
    expect(count()).toEqual(before);
    expect(service.get(first.id)).toEqual(first);
  });

  it('el mismo contenido escrito distinto sí es la misma petición, aunque ya haya pasado la entrega o cambiado el precio', () => {
    const first = create(base());
    clock = Date.parse('2026-12-20T20:00:00.000Z');
    t.db.update(products).set({ priceCents: 1 }).where(eq(products.id, grande)).run();
    const again = service.create({ ...base(), customerName: ' Laura ', note: 'timbre ', scheduledFor: '2026-12-19T14:30:00-06:00' });
    expect(again).toMatchObject({ order: first, isNew: false });
  });

  it('un pago cobrado después no la vuelve otra petición', () => {
    const first = create(base());
    t.db.insert(payments).values({ id: uuid(), orderId: first.id, ...station, cashSessionId, kind: 'payment', method: 'card', amountCents: 100, operatorId, createdAt: '2026-12-19T20:30:00.000Z' }).run();
    expect(service.create(base()).isNew).toBe(false);
  });
});

describe('anticipo mínimo de un encargo', () => {
  const encargo = (amountCents: number, patch: Partial<OrderInput> = {}) => service.create(input({
    scheduledFor: '2026-12-19T20:30:00.000Z', items: [{ productId: grande, quantity: 1, modifierIds: [] }],
    payments: amountCents === 0 ? [] : [{ id: uuid(), method: 'card', amountCents }], ...patch,
  }));
  const avisos = () => t.db.select().from(auditLog).all().filter((row) => row.action === 'anticipo.menosDelMinimo');

  it('sin anticipo o con menos de $100 se guarda, avisa y queda en la bitácora', () => {
    expect(encargo(0)).toMatchObject({ isNew: true, missingDepositCents: 10000 });
    const { order } = encargo(9999);
    expect(avisos()).toMatchObject([
      { operatorId, data: { folio: 1, minimo: 10000, pagado: 0 } },
      { operatorId, entity: 'orders', entityId: order.id, at: order.createdAt, data: { folio: 2, minimo: 10000, pagado: 9999 } },
    ]);
  });

  it('con $100, o en un pedido que no es encargo, no avisa', () => {
    expect(encargo(10000).missingDepositCents).toBeNull();
    expect(encargo(0, { scheduledFor: undefined }).missingDepositCents).toBeNull();
    expect(avisos()).toEqual([]);
  });

  it('si el total es menor que $100, el mínimo es el total', () => {
    const items = [{ productId: refresco, quantity: 1, modifierIds: [] }];
    expect(encargo(0, { items }).missingDepositCents).toBe(4500);
    expect(encargo(4500, { items }).missingDepositCents).toBeNull();
  });

  it('el mínimo es el del ajuste; con $0.00 no hay', () => {
    setMinDeposit(t.db, 15000, operatorId);
    expect(encargo(10000)).toMatchObject({ missingDepositCents: 15000 });
    setMinDeposit(t.db, 0, operatorId);
    expect(encargo(0).missingDepositCents).toBeNull();
    expect(avisos()).toMatchObject([{ data: { minimo: 15000, pagado: 10000 } }]);
  });

  it('un reintento avisa igual, sin otro registro', () => {
    const request = input({ scheduledFor: '2026-12-19T20:30:00.000Z' });
    service.create(request);
    expect(service.create(request)).toMatchObject({ isNew: false, missingDepositCents: 4500 });
    expect(avisos()).toHaveLength(1);
  });
});

describe('folio', () => {
  it('se cuenta por día de la pizzería: cambia a medianoche en México, no en UTC', () => {
    expect([create(input()).folio, create(input()).folio]).toEqual([1, 2]);
    clock = Date.parse('2026-12-15T05:59:00.000Z'); // 11:59 p. m. del 14
    expect(create(input())).toMatchObject({ folio: 3, businessDate: '2026-12-14' });
    clock = Date.parse('2026-12-15T06:00:00.000Z');
    expect(create(input())).toMatchObject({ folio: 1, businessDate: '2026-12-15' });
  });

  it('cada caja lleva el suyo', () => {
    create(input());
    setSetting(t.db, 'device_id', uuid(), 'x');
    expect(create(input()).folio).toBe(1);
  });
});

it('la bitácora registra el pedido y cada pago, sin dirección ni nota', () => {
  const pagoId = uuid();
  const order = create(input({
    serviceType: 'delivery', zoneId: centro, deliveryAddress: 'Hidalgo 14', note: 'portón verde', payments: [{ id: pagoId, method: 'cash', amountCents: 5000, receivedCents: 6000 }],
  }));
  const rows = t.db.select().from(auditLog).all();
  expect(rows).toMatchObject([
    { action: 'pedido.creado', operatorId, entity: 'orders', entityId: order.id, at: order.createdAt, data: { folio: 1, servicio: 'delivery', renglones: 1, total: 8500, envio: 4000, encargoPara: null } },
    { action: 'pago.registrado', operatorId, entity: 'payments', entityId: pagoId, data: { pedido: order.id, metodo: 'cash', monto: 5000, cambio: 1000 } },
  ]);
  expect(JSON.stringify(rows)).not.toMatch(/Hidalgo|portón/);
});

describe('la base también cuida', () => {
  it('un solo envío por pedido, importes enteros y recibido solo en efectivo', () => {
    const order = create(input({ serviceType: 'delivery', zoneId: centro }));
    const row = t.db.select().from(orderItems).where(eq(orderItems.kind, 'delivery')).get()!;
    expect(() => t.db.insert(orderItems).values({ ...row, id: uuid(), position: 9 }).run()).toThrow(/UNIQUE/);
    expect(() => t.db.insert(orderItems).values({ ...row, id: uuid(), position: 9, kind: 'product' }).run()).toThrow(/CHECK/);
    const pago = { orderId: order.id, ...station, cashSessionId, kind: 'payment', method: 'card', amountCents: 100, operatorId, createdAt: 'x' } as const;
    expect(() => t.db.insert(payments).values({ ...pago, id: uuid(), amountCents: 10.5 }).run()).toThrow(/CHECK/);
    expect(() => t.db.insert(payments).values({ ...pago, id: uuid(), amountCents: 0 }).run()).toThrow(/CHECK/);
    expect(() => t.db.insert(payments).values({ ...pago, id: uuid(), receivedCents: 200 }).run()).toThrow(/CHECK/);
    expect(() => t.db.update(orders).set({ cancelledAt: 'x' }).run()).toThrow(/CHECK/);
    expect(() => t.db.update(orders).set({ deliveredAt: 'x' }).run()).toThrow(/CHECK/);
  });
});

describe('migración 0004', () => {
  it('se aplica sobre una base de la D1b con catálogo, sin tocar lo anterior', async () => {
    const folder = join(t.root, 'viejas');
    const old = openDatabase(join(folder, 'caja.db'), migrationsUpTo(4, t.root), join(folder, 'respaldos'));
    const oldStation = seedBranch(old.db, 'Centro');
    await seedOperator(old.db, { name: 'Rosa' });
    const category = seedCategory(old.db, { name: 'Pizzas' });
    seedProduct(old.db, { categoryId: category.id, name: 'Pizza grande' });
    seedZone(old.db, { branchId: oldStation.branchId, name: 'Centro' });
    old.sqlite.close();

    const upgraded = openDatabase(join(folder, 'caja.db'), MIGRATIONS, join(folder, 'respaldos'));
    try {
      expect(upgraded.sqlite.pragma('foreign_key_check')).toEqual([]);
      for (const table of ['branches', 'operators', 'categories', 'products', 'delivery_zones']) {
        expect(upgraded.sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get(), table).toEqual({ n: 1 });
      }
      expect(upgraded.db.select().from(orders).all()).toEqual([]);
    } finally {
      upgraded.sqlite.close();
      removeDir(folder);
    }
  });
});

describe('migración 0005', () => {
  it('se aplica sobre una base de la E1a con pedidos: siguen igual y no se les inventan papeles', async () => {
    const folder = join(t.root, 'e1a');
    const old = openDatabase(join(folder, 'caja.db'), migrationsUpTo(5, t.root), join(folder, 'respaldos'));
    const oldStation = seedBranch(old.db, 'Centro');
    const at = '2026-12-18T12:00:00.000Z';
    // En SQL: el esquema de hoy ya tiene columnas que esa base no conoce.
    old.sqlite.exec(`
      INSERT INTO orders (id, branch_id, device_id, business_date, folio, service_type, customer_name, operator_id, created_at, updated_at)
        VALUES ('pedido', '${oldStation.branchId}', '${oldStation.deviceId}', '2026-12-18', 1, 'pickup', 'Mostrador', 'rosa', '${at}', '${at}');`);
    old.sqlite.close();

    const upgraded = openDatabase(join(folder, 'caja.db'), MIGRATIONS, join(folder, 'respaldos'));
    try {
      expect(upgraded.sqlite.pragma('foreign_key_check')).toEqual([]);
      expect(upgraded.db.select().from(orders).all()).toMatchObject([{ id: 'pedido', folio: 1 }]);
      expect(upgraded.db.select().from(orderPrints).all()).toEqual([]);
      const row = { id: 'papel', orderId: 'pedido', ...oldStation, paper: 'kitchen', isReprint: false, sentAt: at } as const;
      expect(() => upgraded.db.insert(orderPrints).values({ ...row, result: 'printed' }).run(), 'resultado sin hora').toThrow();
      expect(() => upgraded.db.insert(orderPrints).values({ ...row, orderId: 'otro' }).run(), 'pedido que no existe').toThrow();
      upgraded.db.insert(orderPrints).values(row).run();
    } finally {
      upgraded.sqlite.close();
      removeDir(folder);
    }
  });
});
