import { describe, expect, it } from 'vitest';
import type { Order, Payment } from '@pos/core';
import type { HistoryEntry, HistoryOrder, OrderPrint } from '@pos/contracts';
import { cancelledText, correctedText, correctionEffect, dayGroups, entryAmount, entryStatus, historyPayment, moneyRows, printRow, shiftDate } from './resumen';

const NOW = '2026-12-14T20:00:00.000Z';
const entry = (id: string, patch: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id, folio: 5, businessDate: '2026-12-14', createdAt: NOW, customerName: 'Laura', serviceType: 'pickup', zoneName: null, scheduledFor: null,
  deliveredAt: null, cancelledAt: null, totalCents: 18000, balanceCents: 0, paymentStatus: 'paid', ...patch,
});

it('el día anterior y el siguiente, también al cambiar de mes y de año', () => {
  expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01');
  expect(shiftDate('2027-03-01', -1)).toBe('2027-02-28');
});

it('un renglón por método con sus reembolsos, y el total', () => {
  expect(moneyRows({ collected: { cash: 43500, card: 21800, transfer: 0 }, refunded: { cash: 12000, card: 0, transfer: 5000 }, netCents: 48300 })).toEqual([
    { label: 'Efectivo', collected: '$435.00', refunded: '−$120.00', net: '$315.00' },
    { label: 'Tarjeta', collected: '$218.00', refunded: '$0.00', net: '$218.00' },
    { label: 'Transferencia', collected: '$0.00', refunded: '−$50.00', net: '−$50.00' },
    { label: 'Total', collected: '$653.00', refunded: '−$170.00', net: '$483.00' },
  ]);
});

it('los pedidos de otro día van en su grupo', () => {
  const groups = dayGroups({ date: '2026-12-14', orders: [entry('hoy'), entry('ayer', { businessDate: '2026-12-13' })] });
  expect(groups.map(({ title, orders }) => [title, orders.map((o) => o.id)])).toEqual([['Pedidos del día', ['hoy']], ['De otro día, con pagos de este', ['ayer']]]);
  expect(dayGroups({ date: '2026-12-14', orders: [] })).toEqual([]);
});

it('el estado y el importe del renglón', () => {
  const owed = entry('x', { balanceCents: 8000, paymentStatus: 'partial' });
  expect([entryStatus(owed), entryAmount(owed)]).toEqual(['partial', { amount: '$80.00', amountLabel: 'Resta' }]);
  expect(entryStatus(entry('x'))).toBe('paid');
  expect(entryStatus(entry('x', { deliveredAt: NOW }))).toBe('delivered');
  expect(entryStatus({ ...owed, deliveredAt: NOW }), 'entregado sin pagar: importa lo que se debe').toBe('partial');
  const cancelled = { ...owed, cancelledAt: NOW };
  expect([entryStatus(cancelled), entryAmount(cancelled)]).toEqual(['cancelled', { amount: '$180.00', amountLabel: 'Total' }]);
});

describe('el detalle', () => {
  const payment = (id: string, patch: Partial<Payment> = {}): Payment =>
    ({ id, kind: 'payment', method: 'cash', amountCents: 18000, receivedCents: null, operatorId: 'ana', createdAt: '2026-12-13T20:30:00.000Z', ...patch });

  it('un pago dice cuándo, quién y en qué caja; un reembolso resta', () => {
    const paid = payment('a');
    const refund = payment('b', { kind: 'refund', createdAt: NOW });
    const order = { lines: [{ amountCents: 18000 }], payments: [paid, refund] } as unknown as Order;
    const from: Pick<HistoryOrder, 'operators' | 'cash' | 'corrections'> = {
      operators: { ana: 'Ana' }, corrections: [],
      cash: { a: { openedAt: 'x', closedAt: '2026-12-14T04:00:00.000Z', cutMethod: 'cash' }, b: { openedAt: 'x', closedAt: null, cutMethod: null } },
    };
    expect(historyPayment(order, paid, from, NOW)).toMatchObject({
      name: 'Pago en efectivo', details: ['dom 13 dic, 2:30 p. m. · Cobró Ana', 'Corte cerrado: dom 13 dic, 10:00 p. m.'], amount: '$180.00',
    });
    expect(historyPayment(order, refund, from, NOW)).toMatchObject({
      name: 'Reembolso en efectivo', details: ['Hoy, 2:00 p. m. · Devolvió Ana', 'En la caja abierta'], amount: '−$180.00',
    });
    expect(historyPayment(order, paid, { operators: {}, cash: { a: null }, corrections: [] }, NOW).details).toEqual(['dom 13 dic, 2:30 p. m.']);
  });

  it('un pago corregido dice cómo era y, si su corte ya estaba cerrado, cómo quedó ahí', () => {
    const paid = payment('a', { method: 'transfer' });
    const order = { lines: [{ amountCents: 18000 }], payments: [paid] } as unknown as Order;
    const correction = { id: 'c', paymentId: 'a', from: 'card', to: 'transfer', reason: 'Error al capturar', operatorName: 'Rosa', createdAt: NOW } as const;
    const details = (cutMethod: 'card' | 'transfer') => historyPayment(order, paid, {
      operators: {}, cash: { a: { openedAt: 'x', closedAt: '2026-12-14T04:00:00.000Z', cutMethod } }, corrections: [correction, { ...correction, paymentId: 'otro' }],
    }, NOW).details.slice(2);
    expect(details('card')).toEqual(['Corregido: era Tarjeta · hoy, 2:00 p. m. · Rosa · Error al capturar', 'El corte ya estaba cerrado: ahí quedó como Tarjeta']);
    expect(details('transfer')).toHaveLength(1);
  });

  it('antes de corregir dice qué cambia', () => {
    const open = { openedAt: 'x', closedAt: null, cutMethod: null };
    const paid = (method: Payment['method']) => ({ method, amountCents: 18000 });
    expect(correctionEffect(paid('cash'), 'card', open, NOW)).toMatch(/se esperarán \$180\.00 menos en efectivo\.$/);
    expect(correctionEffect(paid('card'), 'cash', open, NOW)).toMatch(/se esperarán \$180\.00 más en efectivo\.$/);
    for (const method of [null, 'transfer'] as const) expect(correctionEffect(paid('card'), method, open, NOW)).toBe('Solo cambia el registro: no abre el cajón.');
    expect(correctionEffect(paid('cash'), 'card', { ...open, closedAt: '2026-12-14T04:00:00.000Z', cutMethod: 'transfer' }, NOW))
      .toBe('Solo cambia el registro: no abre el cajón. Su corte ya está cerrado (dom 13 dic, 10:00 p. m.) y no cambia: ahí seguirá como Transferencia.');
    expect(correctionEffect(paid('cash'), 'card', null, NOW)).toContain('antes de que hubiera cortes');
    expect([0, 1, 2].map(correctedText)).toEqual([null, '1 pago se corrigió después de su corte: el papel dice otra cosa.', '2 pagos se corrigieron después de su corte: el papel dice otra cosa.']);
  });

  it('los papeles y el motivo de cancelación', () => {
    const print = (patch: Partial<OrderPrint> = {}): OrderPrint => ({ id: 'p', paper: 'ticket', isReprint: false, isChange: false, sentAt: NOW, result: 'printed', ...patch });
    expect(printRow(print(), NOW)).toEqual({ key: 'p', name: 'Ticket', detail: 'Hoy, 2:00 p. m. · Impreso' });
    expect(printRow(print({ paper: 'kitchen', isReprint: true, result: null }), NOW)).toMatchObject({ name: 'Orden de cocina, reimpresión', detail: 'Hoy, 2:00 p. m. · En espera' });
    expect(printRow(print({ paper: 'kitchen', isChange: true, result: 'failed' }), NOW)).toMatchObject({ name: 'Cambio a cocina', detail: 'Hoy, 2:00 p. m. · No salió' });
    expect(cancelledText({ cancelledAt: NOW, cancelReason: 'Ya no lo quiso' }, NOW)).toBe('Cancelado: hoy, 2:00 p. m. · Ya no lo quiso');
    expect(cancelledText({ cancelledAt: null, cancelReason: null }, NOW)).toBeNull();
  });
});
