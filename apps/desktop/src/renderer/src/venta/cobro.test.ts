import { describe, expect, it } from 'vitest';
import {
  addPayment, afterRejection, canAddMore, checkoutView, needsLowerAmount, quickCash, removePayment, setCapture, startCheckout, tidyFields, type Checkout,
} from './cobro';

const ctx = { totalCents: 41000, isScheduled: false, minDepositCents: 10000 };
const encargo = { ...ctx, isScheduled: true };
const start = () => startCheckout('p1');
const view = (checkout: Checkout, context = ctx) => checkoutView(checkout, context);
const typed = (patch: Parameters<typeof setCapture>[1], from = start()) => setCapture(from, patch);

describe('un solo pago', () => {
  it('empieza exacto en efectivo: se puede cobrar sin escribir nada', () => {
    expect(view(start())).toMatchObject({
      amountField: '$410.00', receivedField: '$410.00', incomingCents: 41000, paysInFull: true, isBelowMin: false,
      payments: [{ id: 'p1', method: 'cash', amountCents: 41000, receivedCents: 41000 }], result: { label: 'Cambio', cents: 0 },
    });
  });

  it('con $500 da $90 de cambio', () => {
    expect(view(typed({ receivedText: '500' }))).toMatchObject({
      payments: [{ amountCents: 41000, receivedCents: 50000 }], result: { label: 'Cambio', cents: 9000 },
      lines: [{ label: 'cash', cents: 41000 }, { label: 'Pagó con', cents: 50000 }],
    });
  });

  it('en un pedido guardado cubre lo que resta, y el mínimo cuenta lo que ya se pagó', () => {
    const resta = { ...encargo, totalCents: 24000, paidCents: 5000 };
    expect(view(start(), resta)).toMatchObject({ amountField: '$240.00', paysInFull: true, isBelowMin: false });
    expect(view(typed({ amountText: '40' }), resta)).toMatchObject({ paysInFull: false, isBelowMin: true });
    expect(view(typed({ amountText: '50' }), resta)).toMatchObject({ paysInFull: false, isBelowMin: false });
  });

  it('con tarjeta no viaja lo recibido', () => {
    expect(view(typed({ method: 'card' })).payments).toEqual([{ id: 'p1', method: 'card', amountCents: 41000 }]);
  });

  it.each([
    ['tarjeta por más del saldo', { method: 'card', amountText: '500' }, { amountError: 'Con tarjeta, máximo $410.00. Baja el monto o agrega otro pago.', result: { label: 'Sobra', cents: 9000 } }],
    ['efectivo por más del saldo', { amountText: '500' }, { amountError: 'Máximo $410.00. Lo que te dio va en «Pagó con».' }],
    ['no alcanza', { receivedText: '400' }, { receivedError: 'No alcanza: son $410.00.' }],
    ['monto vacío', { amountText: '' }, { amountError: 'Escribe un importe, por ejemplo 150 o 150.50.' }],
    ['«Pagó con» vacío', { receivedText: '' }, { receivedError: 'Escribe con cuánto pagó, por ejemplo 500.' }],
    ['cero', { amountText: '0' }, { amountError: 'El pago debe ser mayor que $0.00.' }],
    ['un cero de más', { receivedText: '10000000' }, { receivedError: 'El importe máximo es $999,999.99.' }],
  ] as const)('%s: no se puede cobrar', (_name, patch, expected) => {
    expect(view(typed(patch))).toMatchObject({ ...expected, payments: null, paysInFull: false, incomingCents: 0 });
  });

  it('con menos del total queda saldo', () => {
    expect(view(typed({ method: 'card', amountText: '100' }))).toMatchObject({ paysInFull: false, incomingCents: 10000, result: { label: 'Resta', cents: 31000 } });
  });
});

describe('varios pagos', () => {
  const first = typed({ amountText: '200', receivedText: '500' });
  const two = addPayment(first, view(first), 'p2');

  it('el segundo empieza en tarjeta por lo que falta, y viajan los dos', () => {
    expect(two.capture).toMatchObject({ id: 'p2', method: 'card' });
    expect(view(two)).toMatchObject({
      remainingCents: 21000, paysInFull: true, incomingCents: 41000,
      payments: [{ id: 'p1', amountCents: 20000, receivedCents: 50000 }, { id: 'p2', method: 'card', amountCents: 21000 }],
      result: { label: 'Cambio', cents: 30000 },
    });
  });

  it('con el monto completo, o con un error, no agrega nada', () => {
    for (const checkout of [start(), typed({ amountText: '900' })]) {
      expect(needsLowerAmount(view(checkout))).toBe(true);
      expect(addPayment(checkout, view(checkout))).toBe(checkout);
    }
  });

  it('quitar uno regresa lo que falta', () => {
    expect(view(removePayment(two, 'p1'))).toMatchObject({ remainingCents: 41000, payments: [{ id: 'p2', amountCents: 41000 }] });
  });

  it('tiene el mismo tope del contrato', () => {
    let checkout = start();
    for (let n = 2; n <= 15; n++) {
      checkout = typed({ method: 'card', amountText: '10' }, checkout);
      checkout = addPayment(checkout, view(checkout), `p${n}`);
    }
    expect(checkout.added).toHaveLength(9);
    expect(canAddMore(checkout)).toBe(false);
  });

  it('si el total baja y lo agregado ya alcanza, se cobra; si pasa, hay que quitar uno', () => {
    expect(view(two, { ...ctx, totalCents: 20000 })).toMatchObject({ paysInFull: true, payments: [{ id: 'p1' }] });
    expect(view(two, { ...ctx, totalCents: 15000 })).toMatchObject({ payments: null, amountError: 'Los pagos agregados pasan del total. Quita uno.' });
  });
});

it('si el total cambió al querer pagarlo completo, el pago sigue al nuevo y no se vuelve anticipo', () => {
  const checkout = typed({ amountText: '410', receivedText: '500' });
  const next = afterRejection(checkout, view(checkout));
  expect(view(next, { ...ctx, totalCents: 43000 })).toMatchObject({ paysInFull: true, incomingCents: 43000, result: { label: 'Cambio', cents: 7000 } });
  const partial = typed({ method: 'card', amountText: '100' });
  expect(afterRejection(partial, view(partial))).toBe(partial);
});

describe('anticipo de un encargo', () => {
  it('avisa con menos del mínimo y deja cobrar', () => {
    const checkout = typed({ method: 'card', amountText: '99.99' });
    expect(view(checkout, encargo)).toMatchObject({ isBelowMin: true, incomingCents: 9999, lines: [{ label: 'Anticipo', cents: 9999 }] });
    expect(view(checkout)).toMatchObject({ isBelowMin: false });
    expect(view(typed({ method: 'card', amountText: '100' }), encargo).isBelowMin).toBe(false);
  });

  it('si el total es menor que el mínimo, el mínimo es el total', () => {
    expect(view(start(), { ...encargo, totalCents: 5000 }).isBelowMin).toBe(false);
  });
});

it('al salir del campo el importe queda con formato, y el que ya tocaba vuelve a seguir al total', () => {
  const checkout = typed({ amountText: '200', receivedText: '500' });
  expect(tidyFields(checkout, view(checkout)).capture).toMatchObject({ amountText: '$200.00', receivedText: '$500.00' });
  const exact = typed({ amountText: '410', receivedText: '410.00' });
  expect(tidyFields(exact, view(exact)).capture).toMatchObject({ amountText: null, receivedText: null });
  const wrong = typed({ receivedText: 'abc' });
  expect(tidyFields(wrong, view(wrong)).capture.receivedText).toBe('abc');
});

it('montos rápidos: los billetes que siguen, sin repetir', () => {
  expect(quickCash(41000)).toEqual([50000, 100000]);
  expect(quickCash(32000)).toEqual([40000, 50000, 100000]);
  expect(quickCash(50000)).toEqual([100000]);
  expect(quickCash(120000)).toEqual([150000, 200000]);
});
