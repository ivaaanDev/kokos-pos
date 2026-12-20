import { describe, expect, it } from 'vitest';
import type { OrderSummary } from '@pos/contracts';
import { countByFilter, deliveryLabel, folioLabel, groupOrders, needsKitchen, orderName, rowDetail, theOrder } from './lista';

/** Una hora de la pizzería, como la guarda main. */
const at = (local: string): string => new Date(`${local}:00-06:00`).toISOString();
const NOW = at('2026-12-13T14:00');

const order = (id: string, patch: Partial<OrderSummary> = {}): OrderSummary => ({
  id, folio: 21, businessDate: '2026-12-13', createdAt: at('2026-12-13T13:50'), customerName: 'Mostrador', serviceType: 'pickup', zoneName: null,
  scheduledFor: null, totalCents: 18000, balanceCents: 18000, paymentStatus: 'unpaid', kitchen: 'out', ...patch,
});
const groups = (orders: OrderSummary[], { filter = 'todas', search = '', now = NOW }: { filter?: Parameters<typeof groupOrders>[1]; search?: string; now?: string } = {}) =>
  groupOrders(orders, filter, search, now).map(({ title, orders: list }) => [title, list.map(({ id }) => id)]);

const mesa = order('mesa', { serviceType: 'dine_in', customerName: 'Mesa 3' });
const llevar = order('llevar', { createdAt: at('2026-12-13T13:10') });
const noche = order('noche', { scheduledFor: at('2026-12-13T19:00'), customerName: 'Jorge' });
const manana = order('mañana', { scheduledFor: at('2026-12-14T00:00') });
const sabado = order('sábado', { scheduledFor: at('2026-12-19T14:00'), serviceType: 'delivery', zoneName: 'Centro' });
const atrasado = order('atrasado', { scheduledFor: at('2026-12-12T20:00'), createdAt: at('2026-12-11T10:00'), folio: 12, customerName: 'Laura Peña' });
const all = [sabado, mesa, manana, noche, atrasado, llevar];

describe('grupos', () => {
  it('Ahora del más viejo al más nuevo; los encargos por su entrega, con los atrasados primero', () => {
    expect(groups(all)).toEqual([['Ahora', ['llevar', 'mesa']], ['Encargos de hoy', ['atrasado', 'noche']], ['Próximos encargos', ['mañana', 'sábado']]]);
    expect(groups([])).toEqual([]);
  });

  it('a medianoche en la pizzería, el encargo de mañana pasa a hoy', () => {
    expect(groups([manana], { now: at('2026-12-13T23:59') })).toEqual([['Próximos encargos', ['mañana']]]);
    expect(groups([manana], { now: at('2026-12-14T00:00') })).toEqual([['Encargos de hoy', ['mañana']]]);
  });

  it('los filtros cuentan todo, y «Encargos» separa los próximos por día', () => {
    expect(countByFilter(all)).toEqual({ todas: 6, mesas: 1, comandas: 1, encargos: 4 });
    expect(groups(all, { filter: 'mesas' })).toEqual([['Ahora', ['mesa']]]);
    expect(groups(all, { filter: 'comandas' })).toEqual([['Ahora', ['llevar']]]);
    expect(groups(all, { filter: 'encargos' })).toEqual([['Encargos de hoy', ['atrasado', 'noche']], ['Mañana, lun 14 dic', ['mañana']], ['sáb 19 dic', ['sábado']]]);
  });
});

describe('buscar', () => {
  it('por nombre, sin acentos ni mayúsculas, en todos los grupos aunque haya un filtro', () => {
    expect(groups(all, { search: 'PENA', filter: 'mesas' })).toEqual([['Encargos de hoy', ['atrasado']]]);
    expect(groups(all, { search: 'nadie' })).toEqual([]);
  });

  it('por folio salen todos los que lo tengan, de cualquier día; uno que solo lo contiene, no', () => {
    const orders = [atrasado, order('hoy', { folio: 12 }), order('otro', { folio: 112 })];
    for (const search of ['12', 'Pedido 12', ' pedido 12 ', '012']) {
      expect(groups(orders, { search }), search).toEqual([['Ahora', ['hoy']], ['Encargos de hoy', ['atrasado']]]);
    }
  });
});

describe('textos', () => {
  it('un pedido de otro día lleva su fecha junto al número', () => {
    expect(folioLabel(mesa, NOW)).toBe('Pedido 21');
    expect(folioLabel(atrasado, NOW)).toBe('Pedido 12 · vie 11 dic');
    expect(folioLabel(mesa, at('2026-12-14T00:00'))).toBe('Pedido 21 · dom 13 dic'); // pasó la medianoche
  });

  it('el renglón', () => {
    expect(rowDetail(mesa, NOW)).toBe('Comer aquí · Pedido 21 · 1:50 p. m.');
    expect(rowDetail({ ...mesa, createdAt: at('2026-12-12T21:00') }, NOW)).toBe('Comer aquí · Pedido 21 · sáb 12 dic · 9:00 p. m.');
    expect(rowDetail(sabado, NOW)).toBe('Domicilio, Centro · sáb 19 dic, 2:00 p. m. · Pedido 21');
    expect(rowDetail(noche, NOW)).toBe('Pasa a recoger · 7:00 p. m. · Pedido 21');
    expect(rowDetail(atrasado, NOW)).toBe('Pasa a recoger · sáb 12 dic, 8:00 p. m. · Pedido 12 · vie 11 dic');
    expect(deliveryLabel(at('2026-12-13T19:00'), NOW)).toBe('Hoy, 7:00 p. m.');
  });

  it('cómo se nombra en los títulos y avisos', () => {
    expect([noche, { ...noche, customerName: 'Mostrador' }, mesa, llevar].map(orderName)).toEqual(['encargo de Jorge', 'encargo 21', 'Mesa 3', 'pedido 21']);
    expect([noche, mesa, llevar].map(theOrder)).toEqual(['el encargo de Jorge', 'la orden de Mesa 3', 'el pedido 21']);
  });

  it('falta en cocina solo si nunca salió y ya toca', () => {
    const never = { kitchen: 'never' } as const;
    expect([{ ...mesa, ...never }, { ...noche, ...never }, { ...atrasado, ...never }].map((o) => needsKitchen(o, NOW))).toEqual([true, true, true]);
    expect([{ ...sabado, ...never }, mesa, { ...mesa, kitchen: 'pending' as const }].map((o) => needsKitchen(o, NOW))).toEqual([false, false, false]);
  });
});
