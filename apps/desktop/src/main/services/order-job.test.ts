import { describe, expect, it } from 'vitest';
import { orderBalance, orderTotal, type Order, type Payment } from '@pos/core';
import { COLUMNS, COLUMNS_DOUBLE, encodeRows, layout, MISSING } from '../devices/escpos';
import { cancelledJob, editedJob, kitchenJob, newOrderJob, reprintTicketJob, sampleOrder } from './order-job';

const base = sampleOrder(27, new Date('2026-12-18T20:05:00.000Z'));
const pay = (method: Payment['method'], patch: Partial<Payment> = {}): Payment =>
  ({ id: method, kind: 'payment', method, amountCents: 100, receivedCents: null, createdAt: base.createdAt, operatorId: 'x', ...patch });
const job = (patch: Partial<Order> = {}, printTicket = true) => newOrderJob({ ...base, ...patch }, { printTicket });

describe('qué sale de un pedido nuevo', () => {
  it('cocina sale siempre; el ticket, según la casilla', () => {
    expect(job()).toMatchObject({ label: 'Pedido 27', ticket: expect.any(Array), kitchen: expect.any(Array) });
    expect(job({}, false)).toMatchObject({ ticket: null, kitchen: expect.any(Array) });
    expect(job({ payments: [] }, false)).toMatchObject({ ticket: null, kitchen: expect.any(Array), drawer: false });
  });

  it('un encargo no manda cocina', () => {
    expect(job({ scheduledFor: '2026-12-20T20:00:00.000Z' })).toMatchObject({ ticket: expect.any(Array), kitchen: null, drawer: true });
  });

  it.each<[string, Payment[], boolean]>([
    ['efectivo', [pay('cash')], true],
    ['mixto con efectivo', [pay('card'), pay('cash')], true],
    ['tarjeta y transferencia', [pay('card'), pay('transfer')], false],
    ['sin cobrar', [], false],
  ])('cajón con %s', (_name, payments, drawer) => {
    expect(job({ payments }).drawer).toBe(drawer);
    expect(job({ payments }, false).drawer, 'sin ticket').toBe(drawer);
  });
});

it('solo cocina: completa, sin cajón aunque haya efectivo, y con «REIMPRESIÓN» si ya había salido', () => {
  const text = (isReprint: boolean) => layout(kitchenJob(base, { isReprint, printedAt: base.createdAt }).kitchen!).map((row) => row.text).join('\n');
  expect(kitchenJob(base, { isReprint: true, printedAt: base.createdAt })).toMatchObject({ label: 'Pedido 27', ticket: null, drawer: false, order: { id: base.id, isReprint: true } });
  expect(text(true)).toContain('REIMPRESIÓN');
  expect(text(false)).not.toContain('REIMPRESIÓN');
});

it('reimprimir el ticket: sin cocina y sin cajón, aunque se haya pagado en efectivo; también el de uno cancelado', () => {
  for (const order of [base, { ...base, cancelledAt: base.createdAt, cancelReason: 'Ya no lo quiso' }]) {
    const reprint = reprintTicketJob(order);
    expect(reprint).toMatchObject({ label: 'Pedido 27', kitchen: null, drawer: false, order: { id: base.id, isReprint: true } });
    const text = layout(reprint.ticket!).map((row) => row.text).join('\n');
    expect(text).toContain('REIMPRESIÓN');
    expect(text.includes('CANCELADO')).toBe(order.cancelledAt !== null);
  }
});

it('todo papel de cocina de otro día lleva la fecha del pedido', () => {
  const printedAt = '2026-12-19T20:05:00.000Z';
  const edited = (state: 'out' | 'outdated') => editedJob(
    base, { ...base, customerName: 'Otro', kitchenRevision: 1 }, { state, printTicket: null, hasCash: false, printedAt },
  ).job;
  const jobs = {
    mandar: kitchenJob(base, { isReprint: false, printedAt }),
    reimprimir: kitchenJob(base, { isReprint: true, printedAt }),
    cancelado: cancelledJob({ ...base, cancelledAt: printedAt }, { tellKitchen: true, hasCash: false, printedAt }),
    cambio: edited('out'),
    completa: edited('outdated'),
  };
  for (const [name, printed] of Object.entries(jobs)) {
    expect(layout(printed!.kitchen!).map((row) => row.text.trim()).join('\n'), name).toContain('PEDIDO DEL\nvie 18 dic 2026');
  }
});

describe('pedido de ejemplo', () => {
  const rows = layout([...job().ticket!, ...job().kitchen!]);
  const text = rows.map((row) => row.text).join('\n');

  it('está pagado completo y en efectivo', () => {
    expect(orderBalance(orderTotal(base.lines), base.payments).balanceCents).toBe(0);
    expect(job().drawer).toBe(true);
  });

  it('los dos papeles dicen que es una prueba', () => {
    for (const lines of [job().ticket!, job().kitchen!]) {
      expect(layout(lines).map((row) => row.text).join(' ').replace(/\s+/g, ' ')).toContain('PRUEBA, no es una venta');
    }
  });

  it('cabe en el papel, y el emoji y las comillas salen legibles', () => {
    for (const row of rows) expect(row.text.length, row.text).toBeLessThanOrEqual(row.double ? COLUMNS_DOUBLE : COLUMNS);
    expect(text).toContain('"normal"');
    expect(text).toContain('(no)');
    expect(text).toContain("Koko's - toca el timbre...");
    expect(encodeRows(rows).includes('?')).toBe(false);
    expect(encodeRows(rows).includes(MISSING)).toBe(false);
  });
});
