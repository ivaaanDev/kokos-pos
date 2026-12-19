import { describe, expect, it } from 'vitest';
import type { Catalog, ChargedOrder, OrderDraftInput, SavedOrder } from '@pos/contracts';
import {
  addPlain, chargedNotice, customerLabel, draftView, emptyDraft, infoDetail, itemAmount, optionDetail, optionGroups, putItem, saveLabel, savedNotice, sellableCategories, sellableProducts,
  setInfo, specialtyCounter, zoneDetail,
} from './draft';

const product = (id: string, name: string, categoryId: string, priceCents: number, patch = {}) =>
  ({ id, name, categoryId, priceCents, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0, active: true, ...patch });
const modifier = (id: string, groupId: string, priceCents = 0, active = true) => ({ id, groupId, name: id, priceCents, active });

const catalog: Catalog = {
  categories: [
    { id: 'bebidas', name: 'Bebidas', emoji: '🥤', active: true },
    { id: 'pizzas', name: 'Pizzas', emoji: '🍕', active: true },
    { id: 'postres', name: 'Postres', emoji: '🍰', active: false },
    { id: 'vacia', name: 'Vacía', emoji: '☕', active: true },
  ],
  products: [
    product('agua', 'Agua', 'bebidas', 2000, { active: false }),
    product('flan', 'Flan', 'postres', 3500),
    product('grande', 'Pizza grande', 'pizzas', 22000, { chargesDelivery: true, freeSpecialties: 3, extraSpecialtyPriceCents: 2000 }),
    product('refresco', 'Refresco 2 L', 'bebidas', 5000),
  ],
  groups: [
    { id: 'extras', categoryId: 'pizzas', name: 'Extras', isSpecialty: false, active: true },
    { id: 'sinNada', categoryId: 'pizzas', name: 'Sin nada', isSpecialty: false, active: true },
    { id: 'viejo', categoryId: 'pizzas', name: 'Viejo', isSpecialty: false, active: false },
    { id: 'esp', categoryId: 'pizzas', name: 'Especialidades', isSpecialty: true, active: true },
  ],
  modifiers: [
    modifier('Hawaiana', 'esp'), modifier('Jamón', 'esp'), modifier('Mexicana', 'esp'), modifier('Pepperoni', 'esp'), modifier('Piña', 'esp', 0, false),
    modifier('Queso extra', 'extras', 3000), modifier('Salsa', 'extras'), modifier('Algo', 'viejo', 100),
  ],
  zones: [
    { id: 'centro', name: 'Centro', costCents: 2500, chargeMode: 'per_trip', active: true },
    { id: 'fuera', name: 'Fuera', costCents: 5000, chargeMode: 'per_item', active: true },
  ],
};
const grande = catalog.products[2]!;
const draft = (patch: Partial<OrderDraftInput> = {}): OrderDraftInput => ({ ...emptyDraft('x'), ...patch });
const pizza = (modifierIds: string[], patch = {}) => ({ productId: 'grande', quantity: 1, modifierIds, ...patch });
const names = (list: ReturnType<typeof sellableProducts>) => list.map((x) => x.product.name);

describe('catálogo a la venta', () => {
  it('sin desactivados, ni los de una categoría desactivada', () => {
    expect(names(sellableProducts(catalog, null, ''))).toEqual(['Pizza grande', 'Refresco 2 L']);
    expect(names(sellableProducts(catalog, 'bebidas', ''))).toEqual(['Refresco 2 L']);
    expect(sellableCategories(catalog).map((c) => c.name)).toEqual(['Bebidas', 'Pizzas']);
  });

  it('buscar no distingue acentos ni mayúsculas y pasa por todas las categorías', () => {
    expect(names(sellableProducts(catalog, 'bebidas', '  PÍZZA '))).toEqual(['Pizza grande']);
    expect(names(sellableProducts(catalog, null, 'flan'))).toEqual([]);
  });

  it('las especialidades van primero, sin grupos vacíos ni opciones desactivadas', () => {
    expect(optionGroups(catalog, grande).map((g) => [g.group.name, g.modifiers.length])).toEqual([['Especialidades', 4], ['Extras', 2]]);
    expect(optionGroups(catalog, catalog.products[3]!)).toEqual([]);
  });
});

describe('especialidades', () => {
  const three = ['Hawaiana', 'Pepperoni', 'Mexicana'];

  it('el contador dice cuántas van gratis y cuánto cuesta la siguiente', () => {
    expect(specialtyCounter(catalog, grande, [])).toBe('0 de 3 gratis · la extra $20.00');
    expect(specialtyCounter(catalog, grande, ['Hawaiana', 'Queso extra', 'Pepperoni'])).toBe('2 de 3 gratis · la extra $20.00');
    expect(specialtyCounter(catalog, grande, three)).toBe('3 de 3 gratis · la extra $20.00');
    expect(specialtyCounter(catalog, grande, [...three, 'Jamón'])).toBe('3 de 3 gratis · 1 extra +$20.00');
    const none = { ...grande, freeSpecialties: 0 };
    expect(specialtyCounter(catalog, none, [])).toBe('Cada una $20.00');
    expect(specialtyCounter(catalog, none, three)).toBe('3 extras +$60.00');
    expect(specialtyCounter(catalog, { ...grande, extraSpecialtyPriceCents: 0 }, three)).toBe('Sin costo extra');
  });

  it('cada mosaico dice lo que cuesta ahora', () => {
    const of = (ids: string[], id: string) => optionDetail(catalog, grande, ids, catalog.modifiers.find((m) => m.id === id)!);
    expect(of(['Hawaiana'], 'Jamón')).toBe('Gratis');
    expect(of(three, 'Jamón')).toBe('+$20.00');
    expect(of(three, 'Mexicana')).toBe('Gratis');
    expect(of(['Jamón', ...three], 'Mexicana')).toBe('+$20.00'); // la cuarta elegida es la que se cobra
    expect(of([], 'Queso extra')).toBe('+$30.00');
    expect(of([], 'Salsa')).toBe('Gratis');
  });

  it('el importe del renglón', () => {
    expect(itemAmount(catalog, grande, [...three, 'Jamón', 'Queso extra'], 2)).toBe(54000);
  });
});

describe('lo que se ve del pedido', () => {
  it('renglones con su detalle, el envío aparte y el total', () => {
    const view = draftView(catalog, draft({
      serviceType: 'delivery', zoneId: 'centro',
      items: [pizza(['Hawaiana', 'Pepperoni', 'Mexicana', 'Jamón', 'Queso extra'], { note: 'sin cebolla' }), { productId: 'refresco', quantity: 2, modifierIds: [] }],
    }));
    expect(view).toEqual({
      lines: [
        { name: 'Pizza grande', quantity: 1, details: ['Hawaiana, Pepperoni, Mexicana, Jamón +$20.00', 'Queso extra +$30.00', 'Nota: sin cebolla'], amountCents: 27000 },
        { name: 'Refresco 2 L', quantity: 2, details: [], amountCents: 10000 },
      ],
      delivery: { name: 'Envío a Centro', detail: 'Por viaje', amountCents: 2500 },
      totalCents: 39500,
    });
  });

  it('por artículo se cobra cada pieza que lleva envío', () => {
    const items = [pizza([], { quantity: 2 }), { productId: 'refresco', quantity: 3, modifierIds: [] }];
    expect(draftView(catalog, draft({ serviceType: 'delivery', zoneId: 'fuera', items })).delivery).toEqual({ name: 'Envío a Fuera', detail: 'Por artículo', amountCents: 10000 });
  });

  it('vacío vale $0.00 y todavía no cobra envío', () => {
    expect(draftView(catalog, draft({ serviceType: 'delivery', zoneId: 'centro' }))).toEqual({ lines: [], delivery: null, totalCents: 0 });
  });
});

describe('cambios', () => {
  it('tocar otra vez un producto sin opciones suma uno', () => {
    const one = addPlain(draft(), 'refresco')!;
    expect(addPlain(one, 'refresco')!.items).toEqual([{ productId: 'refresco', quantity: 2, modifierIds: [] }]);
  });

  it('no se suma a un renglón con nota ni a uno con 99', () => {
    const noted = draft({ items: [{ productId: 'refresco', quantity: 1, modifierIds: [], note: 'frío' }] });
    expect(addPlain(noted, 'refresco')!.items).toHaveLength(2);
    const full = draft({ items: [{ productId: 'refresco', quantity: 99, modifierIds: [] }] });
    expect(addPlain(full, 'refresco')!.items.map((i) => i.quantity)).toEqual([99, 1]);
  });

  it('con 60 renglones ya no cabe otro, pero sí sumar a uno', () => {
    const full = draft({ items: Array.from({ length: 60 }, () => pizza(['Hawaiana'])) });
    expect(addPlain(full, 'refresco')).toBeNull();
    const withDrink = putItem(full, 0, { productId: 'refresco', quantity: 1, modifierIds: [] });
    expect(addPlain(withDrink, 'refresco')!.items[0]).toMatchObject({ quantity: 2 });
  });

  it('cambiar y quitar un renglón no toca los demás', () => {
    const items = [pizza([]), pizza(['Jamón'])];
    const changed = putItem(draft({ items }), 0, pizza(['Hawaiana']));
    expect(changed.items).toEqual([pizza(['Hawaiana']), pizza(['Jamón'])]);
    expect(putItem(changed, 0, null).items).toEqual([pizza(['Jamón'])]);
  });

  it('cada entrega guarda solo lo suyo, y conserva el UUID y los renglones', () => {
    const items = [pizza([])];
    const info = { customerName: ' Ana ', zoneId: 'centro', deliveryAddress: ' Hidalgo 14 ', note: ' ', scheduledFor: '2026-12-19T20:00:00.000Z' };
    expect(setInfo(draft({ items }), { ...info, serviceType: 'delivery' }))
      .toEqual({ id: 'x', serviceType: 'delivery', customerName: 'Ana', zoneId: 'centro', deliveryAddress: 'Hidalgo 14', note: undefined, scheduledFor: info.scheduledFor, items });
    expect(setInfo(draft({ items }), { ...info, serviceType: 'pickup' })).toMatchObject({ zoneId: undefined, deliveryAddress: undefined, scheduledFor: info.scheduledFor });
    expect(setInfo(draft({ items }), { ...info, serviceType: 'dine_in' })).toMatchObject({ zoneId: undefined, deliveryAddress: undefined, scheduledFor: undefined });
  });
});

describe('textos', () => {
  const scheduledFor = '2026-12-19T20:00:00.000Z';

  it('el botón dice lo que guarda', () => {
    expect(saveLabel(draft({ serviceType: 'dine_in' }))).toBe('Guardar mesa');
    expect(saveLabel(draft())).toBe('Guardar comanda');
    expect(saveLabel(draft({ serviceType: 'delivery' }))).toBe('Guardar comanda');
    expect(saveLabel(draft({ scheduledFor }))).toBe('Guardar encargo');
  });

  it('para quién y cómo se entrega', () => {
    expect(customerLabel(draft())).toBe('Mostrador');
    expect(infoDetail(catalog, draft())).toBe('Pasa a recoger');
    expect(infoDetail(catalog, draft({ serviceType: 'delivery', zoneId: 'centro', scheduledFor }))).toBe('Domicilio, Centro · sáb 19 dic 2026, 2:00 p. m.');
    expect(catalog.zones.map(zoneDetail)).toEqual(['$25.00 por viaje', '$50.00 por artículo']);
  });

  it('el aviso se queda solo si hay algo que saber', () => {
    const saved = (patch: Partial<SavedOrder> = {}): SavedOrder => ({ folio: 12, papers: 'queued', missingDepositCents: null, ...patch });
    expect(savedNotice(draft({ serviceType: 'dine_in', customerName: 'Mesa 3' }), saved())).toEqual({ kind: 'success', text: 'Mesa 3 guardada. Pedido 12.' });
    expect(savedNotice(draft(), saved())).toEqual({ kind: 'success', text: 'Pedido 12 guardado.' });
    expect(savedNotice(draft({ scheduledFor }), saved({ papers: 'none', missingDepositCents: 10000 })))
      .toEqual({ kind: 'warning', text: 'Encargo 12 guardado. Sin anticipo: el mínimo es $100.00.' });
    expect(savedNotice(draft(), saved({ papers: 'unconfigured' })))
      .toEqual({ kind: 'warning', text: 'Pedido 12 guardado. No salió la orden de cocina: no hay impresora elegida.' });
    expect(savedNotice(draft(), saved({ papers: 'failed' })).kind).toBe('warning');
  });

  it('al cobrar dice si quedó pagado o cuánto resta, y si no salió nada', () => {
    const charged = (patch: Partial<ChargedOrder> = {}): ChargedOrder => ({ folio: 24, papers: 'queued', missingDepositCents: null, balanceCents: 0, changeCents: 9000, ...patch });
    expect(chargedNotice(draft(), charged(), 41000)).toEqual({ kind: 'success', text: 'Pedido 24 cobrado.' });
    expect(chargedNotice(draft({ scheduledFor }), charged({ balanceCents: 31000 }), 10000)).toEqual({ kind: 'success', text: 'Encargo 24 guardado con $100.00. Resta $310.00.' });
    expect(chargedNotice(draft(), charged({ papers: 'unconfigured' }), 41000)).toEqual({ kind: 'warning', text: 'Pedido 24 cobrado. No hay impresora elegida: no salió nada.' });
    expect(chargedNotice(draft(), charged({ papers: 'failed' }), 41000).kind).toBe('warning');
  });
});
