import { describe, expect, it } from 'vitest';
import {
  cancelPermission, checkPayment, deliveryCharge, isBelowMinDeposit, isCorrectable, matchesOrder, orderBalance, orderStatus, orderTotal, paymentStatus, priceItem, refundable, splitRefund, type OrderLine, type PaymentKind,
} from './index';

const pizza = { priceCents: 18000, freeSpecialties: 3, extraSpecialtyPriceCents: 3000 };
const specialty = (name: string) => ({ name, isSpecialty: true, priceCents: 0 });
const extra = (name: string, priceCents: number) => ({ name, isSpecialty: false, priceCents });
const five = ['Hawaiana', 'Mexicana', 'Pepperoni', 'Tocino', 'Champiñón'].map(specialty);

it('buscar: por nombre sin acentos ni mayúsculas, o por el folio completo', () => {
  const order = { folio: 12, customerName: 'Laura Peña' };
  for (const text of ['PENA', ' laura ', '12', 'Pedido 12', '012']) expect(matchesOrder(order, text), text).toBe(true);
  for (const text of ['1', '112', 'pedido', '12a']) expect(matchesOrder(order, text), text).toBe(false);
});

it('se corrige un pago mientras nada de él se haya devuelto; un reembolso, nunca', () => {
  const a = { id: 'a', kind: 'payment' as const };
  const b = { id: 'b', kind: 'payment' as const };
  const refund = { id: 'r', kind: 'refund' as const, refundOf: 'a' };
  expect([a, b, refund].map((p) => isCorrectable(p, [a, b, refund]))).toEqual([false, true, false]);
});

describe('importe de un renglón', () => {
  it('las primeras 3 especialidades van gratis; cada una de más cuesta el precio extra del producto', () => {
    const amounts = [0, 2, 3, 4, 5].map((n) => priceItem(pizza, five.slice(0, n), 1).amountCents);
    expect(amounts).toEqual([18000, 18000, 18000, 21000, 24000]);
    expect(priceItem(pizza, five, 1).modifiers.map((m) => m.priceCents)).toEqual([0, 0, 0, 3000, 3000]);
  });

  it('el precio guardado en una especialidad no se cobra: manda el del producto', () => {
    const odd = { name: 'Rara', isSpecialty: true, priceCents: 99900 };
    expect(priceItem(pizza, [odd], 1).amountCents).toBe(18000);
    expect(priceItem({ ...pizza, freeSpecialties: 0 }, [odd], 1).amountCents).toBe(21000);
  });

  it('los extras cobran su precio y no gastan especialidades gratis', () => {
    const priced = priceItem(pizza, [extra('Orilla', 2000), ...five.slice(0, 3), extra('Salsa', 0)], 1);
    expect(priced.amountCents).toBe(20000);
    expect(priced.modifiers.map((m) => [m.name, m.priceCents])).toEqual([['Orilla', 2000], ['Hawaiana', 0], ['Mexicana', 0], ['Pepperoni', 0], ['Salsa', 0]]);
  });

  it('el orden en que se eligen no cambia el importe', () => {
    const mods = [...five, extra('Orilla', 2000)];
    expect(priceItem(pizza, [...mods].reverse(), 2).amountCents).toBe(priceItem(pizza, mods, 2).amountCents);
  });

  it('la cantidad multiplica la pieza con sus modificadores', () => {
    expect(priceItem(pizza, [...five.slice(0, 4), extra('Orilla', 2000)], 2)).toMatchObject({ pieceCents: 23000, amountCents: 46000 });
  });

  it('rechaza cantidades y precios que no son enteros', () => {
    for (const quantity of [0, -1, 1.5, NaN]) expect(() => priceItem(pizza, [], quantity), String(quantity)).toThrow(RangeError);
    expect(() => priceItem({ ...pizza, priceCents: 180.5 }, [], 1)).toThrow(RangeError);
    expect(() => priceItem(pizza, [extra('Descuento', -100)], 1)).toThrow(RangeError);
  });
});

describe('envío', () => {
  const mega = (quantity: number) => ({ quantity, chargesDelivery: true, amountCents: 27000 * quantity });
  const soda = (quantity: number) => ({ quantity, chargesDelivery: false, amountCents: 4500 * quantity });
  const outside = { costCents: 5000, chargeMode: 'per_item' } as const;
  const totalWith = (items: ReturnType<typeof mega>[]) => orderTotal([...items, deliveryCharge(outside, items)]);

  it('por artículo se cobra por pieza: 1 Mega a «Fuera de zona» son $320; 2 Mega, $640, en uno o en dos renglones', () => {
    expect(totalWith([mega(1)])).toBe(32000);
    expect(totalWith([mega(2)])).toBe(64000);
    expect(totalWith([mega(1), mega(1)])).toBe(64000);
  });

  it('por artículo solo cuentan las piezas que cobran envío', () => {
    expect(deliveryCharge(outside, [mega(2), soda(3), mega(1)])).toEqual({ quantity: 3, amountCents: 15000 });
    expect(deliveryCharge(outside, [soda(3)])).toEqual({ quantity: 0, amountCents: 0 });
  });

  it('por viaje se cobra una vez, haya lo que haya', () => {
    const trip = { costCents: 4000, chargeMode: 'per_trip' } as const;
    expect(deliveryCharge(trip, [mega(5), soda(1)])).toEqual({ quantity: 1, amountCents: 4000 });
    expect(deliveryCharge(trip, [soda(1)])).toEqual({ quantity: 1, amountCents: 4000 });
  });
});

const movement = (kind: PaymentKind, amountCents: number) => ({ kind, amountCents });

describe('pagos y saldo', () => {
  it('saldo = total − (pagos − reembolsos)', () => {
    expect(orderBalance(54500, [])).toEqual({ paidCents: 0, balanceCents: 54500 });
    expect(orderBalance(54500, [movement('payment', 20000), movement('payment', 30000), movement('refund', 10000)]))
      .toEqual({ paidCents: 40000, balanceCents: 14500 });
  });

  it('estado de pago', () => {
    expect(paymentStatus(54500, [])).toBe('unpaid');
    expect(paymentStatus(54500, [movement('payment', 20000)])).toBe('partial');
    expect(paymentStatus(54500, [movement('payment', 20000), movement('payment', 34500)])).toBe('paid');
    expect(paymentStatus(54500, [movement('payment', 54500), movement('refund', 54500)])).toBe('unpaid');
    expect(paymentStatus(0, [])).toBe('paid');
  });

  it('ningún pago pasa del saldo', () => {
    expect(checkPayment(34500, { method: 'card', amountCents: 34500 })).toEqual({ ok: true, changeCents: 0 });
    for (const method of ['cash', 'card', 'transfer'] as const) {
      expect(checkPayment(34500, { method, amountCents: 34501 })).toEqual({ ok: false, message: 'El pago no puede pasar de lo que resta: $345.00.' });
    }
    expect(checkPayment(0, { method: 'cash', amountCents: 100 })).toEqual({ ok: false, message: 'El pedido ya está pagado.' });
    for (const amountCents of [0, -100, 10.5]) expect(checkPayment(34500, { method: 'cash', amountCents }).ok).toBe(false);
  });

  it('solo el efectivo da cambio', () => {
    expect(checkPayment(54500, { method: 'cash', amountCents: 20000, receivedCents: 50000 })).toEqual({ ok: true, changeCents: 30000 });
    expect(checkPayment(54500, { method: 'cash', amountCents: 54500, receivedCents: 54500 })).toEqual({ ok: true, changeCents: 0 });
    expect(checkPayment(54500, { method: 'cash', amountCents: 20000, receivedCents: 19999 }).ok).toBe(false);
    expect(checkPayment(54500, { method: 'card', amountCents: 20000, receivedCents: 50000 })).toEqual({ ok: false, message: 'Solo el efectivo da cambio.' });
  });

  it('el anticipo mínimo solo se revisa en encargos y nunca pide más que el total', () => {
    const order = { scheduledFor: '2026-12-19T20:30:00.000Z', totalCents: 54500, paidCents: 5000 };
    expect(isBelowMinDeposit(order, 10000)).toBe(true);
    expect(isBelowMinDeposit({ ...order, paidCents: 10000 }, 10000)).toBe(false);
    expect(isBelowMinDeposit({ ...order, totalCents: 5000 }, 10000)).toBe(false);
    expect(isBelowMinDeposit({ ...order, scheduledFor: null }, 10000)).toBe(false);
  });
});

describe('reembolsos', () => {
  const payment = (id: string, amountCents: number) => ({ id, kind: 'payment' as const, amountCents });
  const refund = (refundOf: string, amountCents: number) => ({ id: `r-${refundOf}-${amountCents}`, kind: 'refund' as const, amountCents, refundOf });

  it('de cada pago queda lo que no se ha devuelto de él', () => {
    const list = [payment('a', 20000), payment('b', 5000), refund('a', 8000), refund('b', 5000), refund('a', 2000)];
    expect(refundable(list).map(({ payment: p, cents }) => [p.id, cents])).toEqual([['a', 10000]]);
    expect(refundable([])).toEqual([]);
  });

  it('un reembolso parcial sale del último pago hacia atrás, sin pasar de lo que queda de cada uno', () => {
    const list = [payment('a', 20000), payment('b', 5000), payment('c', 3000), refund('c', 1000)];
    const split = (cents: number) => splitRefund(list, cents).map(({ payment: p, cents: part }) => [p.id, part]);
    expect(split(1500)).toEqual([['c', 1500]]);
    expect(split(8000)).toEqual([['c', 2000], ['b', 5000], ['a', 1000]]);
    expect(split(0)).toEqual([]);
  });

  it('cancelar uno pagado completo pide venta.cancelar; abierto o de $0.00, comanda.cancelar', () => {
    expect(cancelPermission(4000, [movement('payment', 4000)])).toBe('venta.cancelar');
    expect(cancelPermission(4000, [movement('payment', 3999)])).toBe('comanda.cancelar');
    expect(cancelPermission(4000, [])).toBe('comanda.cancelar');
    expect(cancelPermission(0, [])).toBe('comanda.cancelar');
  });
});

describe('estado del pedido', () => {
  const line: OrderLine = { kind: 'delivery', id: 'l', zoneId: 'z', name: 'Centro', chargeMode: 'per_trip', quantity: 1, unitPriceCents: 4000, amountCents: 4000 };
  const order = { lines: [line], payments: [movement('payment', 4000)], scheduledFor: null, deliveredAt: null, cancelledAt: null };

  it('abierto con saldo; cerrado al pagarse', () => {
    expect(orderStatus({ ...order, payments: [] })).toBe('open');
    expect(orderStatus({ ...order, payments: [movement('payment', 1000)] })).toBe('open');
    expect(orderStatus(order)).toBe('closed');
    // De más también está abierto: falta devolver.
    expect(orderStatus({ ...order, payments: [movement('payment', 5000)] })).toBe('open');
  });

  it('un encargo pagado sigue abierto hasta que se entrega, y entregado con saldo también', () => {
    const scheduled = { ...order, scheduledFor: '2026-12-19T20:30:00.000Z' };
    expect(orderStatus(scheduled)).toBe('open');
    expect(orderStatus({ ...scheduled, deliveredAt: '2026-12-19T20:40:00.000Z' })).toBe('closed');
    expect(orderStatus({ ...scheduled, payments: [], deliveredAt: '2026-12-19T20:40:00.000Z' })).toBe('open');
  });

  it('cancelado gana a todo', () => {
    expect(orderStatus({ ...order, payments: [], cancelledAt: '2026-12-18T20:00:00.000Z' })).toBe('cancelled');
  });
});
