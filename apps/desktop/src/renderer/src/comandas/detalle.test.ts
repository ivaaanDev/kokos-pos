import { describe, expect, it } from 'vitest';
import type { Order, OrderLine, Payment } from '@pos/core';
import { cancelledNotice, collectedNotice, lineView, paymentView } from './detalle';

const pizza: OrderLine = {
  kind: 'product', id: 'a', productId: 'p', name: 'Grande', quantity: 2, unitPriceCents: 21000, amountCents: 42000, chargesDelivery: true,
  freeSpecialties: 1, extraSpecialtyPriceCents: 3000, note: 'bien dorada',
  modifiers: [
    { modifierId: 'h', name: 'Hawaiana', isSpecialty: true, priceCents: 0 },
    { modifierId: 'm', name: 'Mexicana', isSpecialty: true, priceCents: 3000 },
    { modifierId: 'q', name: 'Extra queso', isSpecialty: false, priceCents: 2000 },
  ],
};
const envio = { kind: 'delivery', id: 'e', name: 'Centro', amountCents: 2000 } as OrderLine;
const payment = (id: string, createdAt: string, patch: Partial<Payment> = {}): Payment =>
  ({ id, kind: 'payment', method: 'card', amountCents: 20000, receivedCents: null, operatorId: 'ana', createdAt, ...patch });

it('los renglones llevan sus opciones con el precio congelado, y el envío va aparte', () => {
  expect(lineView(pizza)).toEqual({ key: 'a', quantity: 2, name: 'Grande', details: ['Hawaiana, Mexicana +$30.00', 'Extra queso +$20.00', 'Nota: bien dorada'], amount: '$420.00' });
  expect(lineView(envio)).toEqual({ key: 'e', name: 'Envío a Centro', details: [], amount: '$20.00' });
});

it('es anticipo el cobro que no alcanzó el total; el que lo cubre, aunque sea mixto, es pago', () => {
  const payments = [
    payment('1', '2026-12-11T18:00:00.000Z'),
    payment('2', '2026-12-13T18:00:00.000Z', { method: 'cash', amountCents: 10000 }),
    payment('3', '2026-12-13T18:00:00.000Z', { method: 'transfer', amountCents: 14000 }),
  ];
  const order = { lines: [pizza, envio], payments } as unknown as Order;
  const views = payments.map((p) => paymentView(order, p, { ana: 'Ana' }));
  expect(views.map(({ name }) => name)).toEqual(['Anticipo con tarjeta', 'Pago en efectivo', 'Pago con transferencia']);
  expect(views[0]).toMatchObject({ details: ['vie 11 dic 2026 · Cobró Ana'], amount: '−$200.00' });
  expect(paymentView(order, payment('4', '2026-12-13T18:00:00.000Z', { kind: 'refund', operatorId: 'x' }), {})).toMatchObject({ name: 'Reembolso con tarjeta', details: ['dom 13 dic 2026'], amount: '$200.00' });
});

describe('avisos', () => {
  const encargo = { folio: 12, customerName: 'Jorge', serviceType: 'pickup', scheduledFor: 'x' } as const;
  const collected = { folio: 12, papers: 'queued', balanceCents: 0, changeCents: null, isDelivered: false } as const;
  const cancelled = { folio: 12, papers: 'queued', refunds: [], cashCents: 0 } as const;

  it('al cobrar', () => {
    expect(collectedNotice(encargo, collected, 24000)).toEqual({ kind: 'success', text: 'Encargo de Jorge: cobrado.' });
    expect(collectedNotice(encargo, { ...collected, isDelivered: true }, 24000).text).toBe('Encargo de Jorge: cobrado y entregado.');
    expect(collectedNotice(encargo, { ...collected, balanceCents: 4000 }, 20000).text).toBe('Encargo de Jorge: se cobraron $200.00. Resta $40.00.');
    expect(collectedNotice(encargo, { ...collected, papers: 'unconfigured', changeCents: 0 }, 24000)).toEqual({
      kind: 'warning', text: 'Encargo de Jorge: cobrado. No hay impresora elegida: no salió el ticket ni se abrió el cajón.',
    });
  });

  it('al cancelar, lo que hay que sacar del cajón; sin impresora, qué hacer', () => {
    expect(cancelledNotice(encargo, cancelled)).toEqual({ kind: 'success', text: 'Encargo de Jorge: cancelado.' });
    expect(cancelledNotice(encargo, { ...cancelled, cashCents: 20000 })).toEqual({ kind: 'warning', text: 'Encargo de Jorge: cancelado. Saca $200.00 del cajón.' });
    expect(cancelledNotice(encargo, { ...cancelled, cashCents: 20000, papers: 'failed' }).text)
      .toBe('Encargo de Jorge: cancelado. Saca $200.00 del cajón. No se pudo imprimir: avisa a cocina y abre el cajón con la llave.');
  });
});
