import { describe, expect, it } from 'vitest';
import { orderBalance, orderTotal, type Order, type Payment } from '@pos/core';
import { COLUMNS, COLUMNS_DOUBLE, encodeRows, layout, MISSING } from '../devices/escpos';
import { kitchenJob, newOrderJob, sampleOrder } from './order-job';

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
  const text = (isReprint: boolean) => layout(kitchenJob(base, { isReprint }).kitchen!).map((row) => row.text).join('\n');
  expect(kitchenJob(base, { isReprint: true })).toMatchObject({ label: 'Pedido 27', ticket: null, drawer: false, order: { id: base.id, isReprint: true } });
  expect(text(true)).toContain('REIMPRESIÓN');
  expect(text(false)).not.toContain('REIMPRESIÓN');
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
