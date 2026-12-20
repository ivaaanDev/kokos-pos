import { describe, expect, it } from 'vitest';
import { kitchenDiff, type KitchenItem, type KitchenOrder } from './index';

const item = (name: string, quantity = 1, options: string[] = [], note: string | null = null): KitchenItem & { kind: 'product' } => ({
  kind: 'product', productId: name, name, quantity, note, modifiers: options.map((o) => ({ modifierId: o, name: o, isSpecialty: true })),
});
const order = (lines: KitchenOrder['lines'], patch: Partial<KitchenOrder> = {}): KitchenOrder =>
  ({ serviceType: 'dine_in', customerName: 'Mesa 3', deliveryAddress: null, note: null, scheduledFor: null, lines, ...patch });
const short = (items: readonly KitchenItem[]) => items.map((i) => [i.quantity, i.name, ...i.modifiers.map((m) => m.name), ...(i.note ? [i.note] : [])].join(' '));
const diff = (before: KitchenOrder['lines'], after: KitchenOrder['lines']) => {
  const { added, removed, info, isEmpty } = kitchenDiff(order(before), order(after));
  return { added: short(added), removed: short(removed), info, isEmpty };
};

describe('lo que cocina no sabe de una edición', () => {
  it('productos nuevos, quitados y con otra cantidad: solo la diferencia', () => {
    expect(diff([item('Pizza', 2), item('Refresco'), item('Alitas', 3)], [item('Pizza', 3), item('Alitas'), item('Papas')]))
      .toEqual({ added: ['1 Pizza', '1 Papas'], removed: ['1 Refresco', '2 Alitas'], info: [], isEmpty: false });
  });

  it('otra opción u otra nota: se quita lo anterior y se agrega lo nuevo', () => {
    expect(diff([item('Pizza', 2, ['Jamón'])], [item('Pizza', 2, ['Jamón', 'Piña'])])).toMatchObject({ added: ['2 Pizza Jamón Piña'], removed: ['2 Pizza Jamón'] });
    expect(diff([item('Pizza')], [item('Pizza', 1, [], 'sin cebolla')])).toMatchObject({ added: ['1 Pizza sin cebolla'], removed: ['1 Pizza'] });
  });

  it('lo mismo en otros renglones, en otro orden o con las opciones en otro orden no es un cambio', () => {
    expect(diff([item('Pizza', 2, ['a', 'b']), item('Refresco')], [item('Refresco'), item('Pizza', 1, ['b', 'a']), item('Pizza', 1, ['a', 'b'])]).isEmpty).toBe(true);
    expect(diff([item('Pizza', 1, ['a'])], [item('Pizza', 1, ['a']), item('Pizza', 1, ['a'])])).toMatchObject({ added: ['1 Pizza a'], removed: [] });
  });

  it('los datos que cambiaron', () => {
    const zone = (name: string) => ({ kind: 'delivery' as const, name });
    const home = order([item('Pizza'), zone('Centro')], { serviceType: 'delivery', deliveryAddress: 'Casa azul' });
    expect(kitchenDiff(home, { ...home, customerName: 'Laura', note: 'x', scheduledFor: 'y', deliveryAddress: 'Casa verde', lines: [item('Pizza'), zone('Norte')] }).info)
      .toEqual(['customer', 'zone', 'address', 'schedule', 'note']);
    // Ya no es a domicilio: con decir eso basta.
    expect(kitchenDiff(home, order([item('Pizza')], { serviceType: 'pickup' })).info).toEqual(['service']);
  });
});
