// Los papeles se revisan como salen: pedido guardado en una base real, leído de ahí y acomodado con `layout()`.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { orders, payments, products } from '../db/schema';
import { COLUMNS, COLUMNS_DOUBLE, MISSING, encodeRows, layout } from '../devices/escpos';
import { toCurrentOperator } from './auth';
import { OrderService, type OrderInput } from './orders';
import type { ReceiptOptions } from './receipt';
import type { Station } from './station';
import { openTestDb, seedBranch, seedCash, seedCategory, seedGroup, seedModifier, seedOperator, seedProduct, seedZone, type TestDb } from './test-db';

let t: TestDb;
let station: Station;
let cashSessionId: string;
let service: OrderService;
let clock: number;
let operatorId: string;
let grande: string;
let refresco: string;
let specialties: string[];
let orilla: string;
let salsa: string;
let centro: string;

const uuid = () => crypto.randomUUID();
const SAME_DAY = '2026-12-15T05:59:00.000Z'; // 11:59 p. m. del 14 en la pizzería
const NEXT_DAY = '2026-12-15T06:00:00.000Z';

/** El papel como texto. «#» marca los renglones en doble tamaño. Ninguno pasa de su ancho ni lleva letras sin imprimir. */
function paper(id: string, options: ReceiptOptions | { readonly paper: 'ticket' | 'cuenta' | 'cocina'; readonly reprint?: boolean }): string {
  // Si no se dice cuándo, la orden de cocina se imprime el mismo día en que se pidió.
  const rows = layout(service.receipt(id, { printedAt: SAME_DAY, ...options } as ReceiptOptions));
  for (const row of rows) expect(row.text.length, row.text).toBeLessThanOrEqual(row.double ? COLUMNS_DOUBLE : COLUMNS);
  expect(encodeRows(rows).includes(MISSING), 'letras fuera de CP850').toBe(false);
  return rows.map((row) => (row.double ? `#${row.text}` : row.text)).join('\n');
}

const simple = (patch: Partial<OrderInput> = {}): string => service.create({
  id: uuid(), serviceType: 'pickup', items: [{ productId: refresco, quantity: 1, modifierIds: [] }], payments: [], ...patch,
}).order.id;

const encargo = (patch: Partial<OrderInput> = {}): string => simple({
  serviceType: 'delivery',
  zoneId: centro,
  customerName: 'Laura',
  deliveryAddress: 'Hidalgo 14, portón verde frente a la primaria',
  note: 'tocar el timbre',
  scheduledFor: '2026-12-19T20:30:00.000Z',
  items: [
    { productId: grande, quantity: 2, modifierIds: [...specialties, orilla], note: 'bien cocida' },
    { productId: refresco, quantity: 1, modifierIds: [] },
  ],
  payments: [{ id: uuid(), method: 'cash', amountCents: 20000, receivedCents: 50000 }],
  ...patch,
});

const movement = (orderId: string, patch: Partial<typeof payments.$inferInsert>) => t.db.insert(payments).values({
  id: uuid(), orderId, ...station, cashSessionId, kind: 'payment', method: 'card', amountCents: 100, operatorId, createdAt: '2026-12-19T20:40:00.000Z', ...patch,
}).run();
const cancel = (id: string) => t.db.update(orders).set({ cancelledAt: '2026-12-15T18:00:00.000Z', cancelReason: 'Ya no lo quiere' }).where(eq(orders.id, id)).run();

beforeEach(async () => {
  t = openTestDb();
  station = seedBranch(t.db);
  cashSessionId = seedCash(t.db);
  const rosa = await seedOperator(t.db, { name: 'Rosa' });
  operatorId = rosa.id;
  clock = Date.parse('2026-12-14T23:40:00.000Z');
  service = new OrderService(t.db, { current: () => toCurrentOperator(rosa) }, () => clock);
  const pizzas = seedCategory(t.db, { name: 'Pizzas' }).id;
  grande = seedProduct(t.db, { categoryId: pizzas, name: 'Pizza grande', priceCents: 18000, chargesDelivery: true, freeSpecialties: 3, extraSpecialtyPriceCents: 3000 }).id;
  refresco = seedProduct(t.db, { categoryId: seedCategory(t.db, { name: 'Bebidas' }).id, name: 'Refresco 2 L', priceCents: 4500 }).id;
  const group = seedGroup(t.db, { categoryId: pizzas, name: 'Especialidades', isSpecialty: true }).id;
  specialties = ['Hawaiana', 'Mexicana', 'Pepperoni', 'Tocino'].map((name) => seedModifier(t.db, { groupId: group, name }).id);
  const extras = seedGroup(t.db, { categoryId: pizzas, name: 'Extras' }).id;
  orilla = seedModifier(t.db, { groupId: extras, name: 'Orilla de queso', priceCents: 2000 }).id;
  salsa = seedModifier(t.db, { groupId: extras, name: 'Salsa aparte', priceCents: 0 }).id;
  centro = seedZone(t.db, { branchId: station.branchId, name: 'Centro', costCents: 4000 }).id;
});
afterEach(() => t.cleanup());

const DASH = '-'.repeat(COLUMNS);

it('ticket de un encargo a domicilio con anticipo', () => {
  expect(paper(encargo(), { paper: 'ticket' })).toBe([
    "#      KOKO'S PIZZA",
    '                   DOMICILIO',
    '     Folio 1 · lun 14 dic 2026, 5:40 p. m.',
    DASH,
    'ENCARGO PARA',
    '#sáb 19 dic 2026',
    '#2:30 p. m.',
    DASH,
    'Laura',
    'Zona: Centro',
    'Dirección: Hidalgo 14, portón verde frente a la',
    'primaria',
    'Nota: tocar el timbre',
    DASH,
    '2 x Pizza grande                         $460.00',
    '- Hawaiana, Mexicana, Pepperoni, Tocino',
    '+ 1 especialidad extra $30.00 c/u',
    '+ Orilla de queso $20.00 c/u',
    '* Nota: bien cocida',
    '1 x Refresco 2 L                          $45.00',
    'Envío Centro                              $40.00',
    DASH,
    '#TOTAL            $545.00',
    'Anticipo · Efectivo                      $200.00',
    'Recibido $500.00 · Cambio $300.00',
    'Pagado $200.00 · Resta $345.00',
    '#POR COBRAR       $345.00',
    DASH,
    '          ¡Gracias por su preferencia!',
  ].join('\n'));
});

it('cocina de ese encargo: todas las especialidades, el día en que se pidió y ningún precio', () => {
  expect(paper(encargo(), { paper: 'cocina' })).toBe([
    '                ORDEN DE COCINA',
    '#        FOLIO 1',
    '                   DOMICILIO',
    DASH,
    'ENCARGO PARA',
    '#sáb 19 dic 2026',
    '#2:30 p. m.',
    'Pedido el lun 14 dic 2026',
    DASH,
    '#Laura',
    'Zona: Centro',
    'Dirección: Hidalgo 14, portón verde frente a la',
    'primaria',
    'Nota: tocar el timbre',
    DASH,
    '#2 x PIZZA GRANDE',
    '- Hawaiana',
    '- Mexicana',
    '- Pepperoni',
    '- Tocino',
    '+ Orilla de queso',
    '* NOTA: bien cocida',
    '#1 x REFRESCO 2 L',
    DASH,
  ].join('\n'));
});

/** Lo que va debajo del título cuando el pedido es de otro día. */
const DATED = ['#        FOLIO 1', '                   PEDIDO DEL', '#    lun 14 dic 2026'].join('\n');

describe('cocina de un pedido de otro día', () => {
  it('lleva la fecha del pedido en grande junto al folio, también si es reimpresión', () => {
    const id = simple();
    expect(paper(id, { paper: 'cocina', printedAt: SAME_DAY })).not.toContain('PEDIDO DEL');
    expect(paper(id, { paper: 'cocina', printedAt: NEXT_DAY })).toContain(`${DATED}\n                 PASA A RECOGER\n`);
    expect(paper(id, { paper: 'cocina', printedAt: NEXT_DAY, reprint: true })).toMatch(/REIMPRESIÓN[^]*PEDIDO DEL/);
  });

  it('«CANCELADO» también', () => {
    const id = simple();
    cancel(id);
    expect(paper(id, { paper: 'cocina', printedAt: NEXT_DAY })).toMatch(/CANCELADO[^]*PEDIDO DEL\n# {4}lun 14 dic 2026/);
  });

  it('en un encargo solo la entrega va en grande; la fecha del pedido, en chico, igual que si se imprime ese día', () => {
    const id = encargo();
    const text = paper(id, { paper: 'cocina', printedAt: '2026-12-19T18:00:00.000Z' });
    expect(text).toContain('ENCARGO PARA\n#sáb 19 dic 2026\n#2:30 p. m.\nPedido el lun 14 dic 2026\n');
    expect(text).not.toContain('PEDIDO DEL');
    expect(text).toBe(paper(id, { paper: 'cocina', printedAt: SAME_DAY }));
    cancel(id);
    expect(paper(id, { paper: 'cocina', printedAt: NEXT_DAY })).toMatch(/CANCELADO[^]*\nPedido el lun 14 dic 2026\n/);
  });
});

describe('pagos en el ticket', () => {
  const after = (text: string) => text.slice(text.indexOf('#TOTAL')).split('\n').slice(1, -2);

  it('sin pagos solo dice lo que falta cobrar, en grande', () => {
    expect(after(paper(simple(), { paper: 'ticket' }))).toEqual(['#POR COBRAR        $45.00']);
  });

  it('pagado con dos métodos: sin «Anticipo» ni «POR COBRAR»', () => {
    const id = simple({ payments: [{ id: uuid(), method: 'cash', amountCents: 2000 }, { id: uuid(), method: 'card', amountCents: 2500 }] });
    expect(after(paper(id, { paper: 'ticket' }))).toEqual([
      'Efectivo                                  $20.00',
      'Tarjeta                                   $25.00',
      'Pagado $45.00 · Resta $0.00',
    ]);
  });

  it('un pago de otro día lleva su fecha, y un reembolso resta', () => {
    const id = encargo();
    movement(id, { amountCents: 34500 });
    movement(id, { kind: 'refund', method: 'transfer', amountCents: 10000 });
    expect(after(paper(id, { paper: 'ticket' }))).toEqual([
      'Anticipo · Efectivo                      $200.00',
      'Recibido $500.00 · Cambio $300.00',
      'Anticipo · Tarjeta · sáb 19 dic 2026     $345.00',
      'Reembolso · Transferencia · sáb 19 dic',
      '2026                                    -$100.00',
      'Pagado $445.00 · Resta $100.00',
      '#POR COBRAR       $100.00',
    ]);
  });
});

describe('reimpresión', () => {
  it('solo cambia por «REIMPRESIÓN», aunque el catálogo ya sea otro', () => {
    const id = encargo();
    const first = { ticket: paper(id, { paper: 'ticket' }), cocina: paper(id, { paper: 'cocina' }) };
    t.db.update(products).set({ priceCents: 99900, extraSpecialtyPriceCents: 1 }).run();
    clock += 86_400_000;
    for (const kind of ['ticket', 'cocina'] as const) {
      const lines = paper(id, { paper: kind, reprint: true }).split('\n');
      expect(lines.filter((line) => line.trim() === 'REIMPRESIÓN')).toHaveLength(1);
      expect(lines.filter((line) => line.trim() !== 'REIMPRESIÓN').join('\n')).toBe(first[kind]);
    }
  });

  it('sale con los pagos de ese momento', () => {
    const id = encargo();
    movement(id, { amountCents: 34500 });
    const text = paper(id, { paper: 'ticket', reprint: true });
    expect(text).toContain('Pagado $545.00 · Resta $0.00');
    expect(text).not.toMatch(/Anticipo|POR COBRAR/);
  });
});

it('la cuenta dice que no es comprobante y lo que se debe; nunca «REIMPRESIÓN»', () => {
  const id = simple({ serviceType: 'dine_in', customerName: 'Mesa 3' });
  const text = paper(id, { paper: 'cuenta' });
  expect(text).toContain('CUENTA, no es comprobante de pago');
  expect(text).toContain('COMER AQUÍ');
  expect(text).toContain('\nMesa 3\n');
  expect(text).toContain('#POR COBRAR        $45.00');
  expect(text).not.toContain('REIMPRESIÓN');
});

it('un pedido cancelado lo dice en los tres papeles y no pide cobrar', () => {
  const id = simple({ payments: [{ id: uuid(), method: 'cash', amountCents: 2000 }] });
  cancel(id);
  for (const kind of ['ticket', 'cuenta', 'cocina'] as const) {
    const text = paper(id, { paper: kind });
    expect(text).toMatch(/^# +CANCELADO$/m);
    expect(text).not.toMatch(/POR COBRAR|Resta|Anticipo/);
  }
});

it('precios por pieza: «c/u» solo si hay más de una; lo que no cuesta sale sin precio', () => {
  const one = paper(simple({ items: [{ productId: grande, quantity: 1, modifierIds: [...specialties, orilla, salsa] }] }), { paper: 'ticket' });
  expect(one).toContain('\n+ 1 especialidad extra $30.00\n+ Orilla de queso $20.00\n+ Salsa aparte\n');
  t.db.update(products).set({ freeSpecialties: 2 }).where(eq(products.id, grande)).run();
  const two = paper(simple({ items: [{ productId: grande, quantity: 1, modifierIds: specialties }] }), { paper: 'ticket' });
  expect(two).toContain('+ 2 especialidades extra $30.00 c/u');
});

it('la cocina nunca lleva importes, ni nombres largos que se salgan', () => {
  t.db.update(products).set({ name: 'Pizza familiar rectangular con orilla rellena de queso' }).where(eq(products.id, grande)).run();
  const text = paper(encargo(), { paper: 'cocina' });
  expect(text).not.toContain('$');
  expect(text).not.toMatch(/Efectivo|TOTAL|Envío/);
  expect(text).toContain('#2 x PIZZA FAMILIAR');
});

describe('cambio a una orden', () => {
  /** El pedido como estaba, y el papel de lo que le cambió. */
  const change = (id: string, patch: Partial<Parameters<OrderService['update']>[0]['order']>, printedAt = SAME_DAY): string => {
    const { order: before, version } = service.getVersioned(id);
    const items = before.lines.flatMap((l) => (l.kind === 'product' ? [{ id: l.id, productId: l.productId, quantity: l.quantity, modifierIds: l.modifiers.map((m) => m.modifierId), note: l.note ?? undefined }] : []));
    const order = { id, serviceType: before.serviceType, customerName: before.customerName, note: before.note ?? undefined, items, ...patch };
    clock += 1000;
    service.update({ version, order, payment: null, refund: null });
    return paper(id, { paper: 'cambio', printedAt, before });
  };

  it('folio y mesa en grande, y solo lo que cambió, sin precios', () => {
    const id = simple({ serviceType: 'dine_in', customerName: 'Mesa 3' });
    expect(change(id, { items: [{ id: uuid(), productId: grande, quantity: 1, modifierIds: [specialties[0]!, orilla], note: 'bien cocida' }] })).toBe([
      '               CAMBIO A UNA ORDEN',
      '#        FOLIO 1',
      '                   COMER AQUÍ',
      DASH,
      '#Mesa 3',
      DASH,
      '#        AGREGADO',
      '#1 x PIZZA GRANDE',
      '- Hawaiana',
      '+ Orilla de queso',
      '* NOTA: bien cocida',
      DASH,
      '#        QUITADO',
      '#1 x REFRESCO 2 L',
      DASH,
    ].join('\n'));
  });

  it('de otro día lleva su fecha', () => {
    const id = simple({ serviceType: 'dine_in', customerName: 'Mesa 3' });
    expect(change(id, { customerName: 'Mesa 5' }, NEXT_DAY)).toContain(`CAMBIO A UNA ORDEN\n${DATED}\n                   COMER AQUÍ\n`);
    const encargado = change(simple({ scheduledFor: '2026-12-19T20:30:00.000Z' }), { customerName: 'Laura', scheduledFor: '2026-12-19T20:30:00.000Z' }, NEXT_DAY);
    expect(encargado).toContain('ENCARGO PARA\n#sáb 19 dic 2026\n#2:30 p. m.\nPedido el lun 14 dic 2026\n');
    expect(encargado).not.toContain('PEDIDO DEL');
  });

  it('solo cambian los datos: «CAMBIO», con lo nuevo y lo de antes', () => {
    const id = simple({ serviceType: 'dine_in', customerName: 'Mesa 3' });
    const printed = change(id, { customerName: 'Mesa 5', note: 'con prisa' });
    expect(printed).toContain('Mesa o cliente: Mesa 5\nAntes: Mesa 3\nNota: con prisa\nAntes: ninguna');
    expect(printed).not.toMatch(/AGREGADO|QUITADO|REFRESCO/);
  });
});
