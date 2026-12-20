import { describe, expect, it } from 'vitest';
import type { Order, OrderLine, Payment } from '@pos/core';
import type { Catalog, UpdatedOrder } from '@pos/contracts';
import { addPlain, draftView, emptyDraft, putItem } from './draft';
import { editDiff, editOrder, editView, hasChanges, lineMark, tellsKitchen, unsavedText, updatedNotice, withIds } from './edicion';
import { lineCatalog, zoneCatalog } from './guardado';

// El Menú de hoy: todo cuesta distinto que cuando se guardó el pedido, y la zona y el queso ya no están.
const catalog: Catalog = {
  categories: [{ id: 'comida', name: 'Comida', emoji: '🍕', active: true }],
  products: [
    { id: 'pizza', name: 'Pizza nueva', categoryId: 'comida', priceCents: 99900, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 99900, active: false },
    { id: 'papas', name: 'Papas', categoryId: 'comida', priceCents: 5000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0, active: true },
  ],
  groups: [
    { id: 'esp', categoryId: 'comida', name: 'Especialidades', isSpecialty: true, active: true },
    { id: 'extras', categoryId: 'comida', name: 'Extras', isSpecialty: false, active: true },
  ],
  modifiers: [
    { id: 'jamon', groupId: 'esp', name: 'Jamón', priceCents: 0, active: true },
    { id: 'piña', groupId: 'esp', name: 'Piña', priceCents: 0, active: true },
    { id: 'queso', groupId: 'extras', name: 'Queso', priceCents: 99900, active: false },
    { id: 'orilla', groupId: 'extras', name: 'Orilla', priceCents: 2000, active: true },
  ],
  zones: [
    { id: 'centro', name: 'Centro', costCents: 99900, chargeMode: 'per_trip', active: false },
    { id: 'norte', name: 'Norte', costCents: 7000, chargeMode: 'per_trip', active: true },
  ],
};
const pizza: OrderLine = {
  kind: 'product', id: 'l1', productId: 'pizza', name: 'Pizza', quantity: 2, unitPriceCents: 20000, amountCents: 42000, chargesDelivery: true,
  freeSpecialties: 1, extraSpecialtyPriceCents: 3000, note: null,
  modifiers: [{ modifierId: 'jamon', name: 'Jamón', isSpecialty: true, priceCents: 0 }, { modifierId: 'queso', name: 'Queso', isSpecialty: false, priceCents: 1000 }],
};
const papas: OrderLine = { ...pizza, id: 'l2', productId: 'papas', name: 'Papas', quantity: 1, unitPriceCents: 4000, amountCents: 4000, chargesDelivery: false, modifiers: [] };
const centro: OrderLine = { kind: 'delivery', id: 'l3', zoneId: 'centro', name: 'Centro', chargeMode: 'per_item', quantity: 2, unitPriceCents: 2500, amountCents: 5000 };
const payment = (id: string, amountCents: number): Payment =>
  ({ id, kind: 'payment', method: 'card', amountCents, receivedCents: null, operatorId: 'ana', createdAt: 'x' });
const order = (patch: Partial<Order> = {}): Order => ({
  id: 'o', folio: 21, businessDate: '2026-12-13', branchId: 'b', deviceId: 'd', operatorId: 'ana', serviceType: 'delivery', customerName: 'Laura', deliveryAddress: 'Casa azul',
  note: null, scheduledFor: null, createdAt: 'x', deliveredAt: null, cancelledAt: null, cancelReason: null, lines: [pizza, papas, centro], payments: [], ...patch,
});
const base = order();
const draft = editOrder(base);

describe('precios al editar', () => {
  it('sin tocar nada vale lo mismo que al guardarlo, aunque el Menú haya cambiado', () => {
    expect(draftView(catalog, draft, base)).toMatchObject({
      lines: [{ name: 'Pizza', details: ['Jamón', 'Queso +$10.00'], amountCents: 42000 }, { name: 'Papas', amountCents: 4000 }],
      delivery: { name: 'Envío a Centro', amountCents: 5000 }, totalCents: 51000,
    });
    expect(hasChanges(base, draft)).toBe(false);
  });

  it('con otra cantidad o una opción nueva, lo que ya tenía conserva su precio', () => {
    const next = putItem(draft, 0, { productId: 'pizza', quantity: 3, modifierIds: ['jamon', 'queso', 'piña', 'orilla'] });
    expect(next.items[0]!.id).toBe('l1');
    expect(draftView(catalog, next, base)).toMatchObject({ lines: [{ amountCents: 3 * (20000 + 1000 + 3000 + 2000) }, {}], delivery: { amountCents: 7500 } });
  });

  it('tocar un producto agrega un renglón con el precio de hoy; el segundo toque suma a ese', () => {
    const once = withIds(addPlain(draft, 'papas', base)!);
    const twice = withIds(addPlain(once, 'papas', base)!);
    expect(draftView(catalog, twice, base).lines.map((l) => [l.name, l.quantity, l.amountCents])).toEqual([['Pizza', 2, 42000], ['Papas', 1, 4000], ['Papas', 2, 10000]]);
    expect(twice.items[2]!.id).toBe(once.items[2]!.id);
    expect(once.items[2]!.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('la zona guardada sigue disponible con su costo; otra cuesta lo de hoy', () => {
    expect(zoneCatalog(catalog, base).zones.map((z) => [z.name, z.costCents, z.active])).toEqual([['Centro', 2500, true], ['Norte', 7000, true]]);
    expect(zoneCatalog(catalog, null)).toBe(catalog);
    expect(draftView(catalog, { ...draft, zoneId: 'norte' }, base).delivery?.amountCents).toBe(7000);
  });

  it('un producto que ya no está en el catálogo se arma con lo guardado', () => {
    expect(lineCatalog({ ...catalog, products: [] }, pizza as Parameters<typeof lineCatalog>[1]).product).toMatchObject({ name: 'Pizza', priceCents: 20000, active: false });
  });

  it('lo que resta o lo que hay que devolver, del último pago hacia atrás', () => {
    expect(editView(catalog, order({ payments: [payment('a', 1000)] }), draft)).toMatchObject({ totalCents: 51000, paidCents: 1000, owedCents: 50000, giveBackCents: 0, refunds: [] });
    const paid = order({ payments: [payment('a', 50000), payment('b', 1000)] });
    const view = editView(catalog, paid, putItem(draft, 1, null));
    expect(view).toMatchObject({ owedCents: 0, giveBackCents: 4000 });
    expect(view.refunds.map((r) => [r.payment.id, r.cents])).toEqual([['b', 1000], ['a', 3000]]);
  });
});

describe('qué cambió', () => {
  it('cada renglón dice si es nuevo o distinto', () => {
    const [first] = draft.items;
    expect(lineMark(base, first!, true)).toBeNull();
    expect(lineMark(base, { ...first!, quantity: 3 }, true)).toBe('Cambiado, sin mandar a cocina');
    expect(lineMark(base, { productId: 'papas', quantity: 1, modifierIds: [], id: 'nuevo' }, true)).toBe('Agregado, sin mandar a cocina');
    expect(lineMark(base, { ...first!, note: 'x' }, false)).toBe('Cambiado, sin guardar');
  });

  it('el mismo producto quitado y vuelto a poner no es nada para cocina, pero sí hay que guardarlo', () => {
    const next = withIds(addPlain(putItem(draft, 1, null), 'papas', base)!);
    expect(editDiff(catalog, base, next).isEmpty).toBe(true);
    expect(hasChanges(base, next)).toBe(true);
    expect(unsavedText(base, editDiff(catalog, base, next), true)).toBe('Cambiaste el pedido.');
  });

  it('la pregunta al salir dice qué falta por guardar', () => {
    const mesa = order({ serviceType: 'dine_in', customerName: 'Mesa 3', deliveryAddress: null, lines: [papas] });
    const start = editOrder(mesa);
    const added = withIds(addPlain(start, 'papas', mesa)!);
    expect(unsavedText(mesa, editDiff(catalog, mesa, added), true)).toBe('Agregaste 1 Papas a Mesa 3. Cocina todavía no lo recibe.');
    expect(unsavedText(mesa, editDiff(catalog, mesa, { ...start, customerName: 'Mesa 5', note: 'x' }), false)).toBe('Cambiaste el nombre y la nota.');
    const without = { ...draft, items: [], zoneId: 'norte' };
    expect(unsavedText(base, editDiff(catalog, base, without), true)).toBe('Quitaste 2 Pizza y 1 Papas. Cambiaste la zona. Cocina todavía no lo recibe.');
  });

  it('un encargo que nunca se mandó no avisa a cocina', () => {
    expect(tellsKitchen('never', { scheduledFor: 'x' })).toBe(false);
    expect(tellsKitchen('never', {})).toBe(true);
    expect(tellsKitchen('out', { scheduledFor: 'x' })).toBe(true);
  });
});

describe('avisos', () => {
  const updated: UpdatedOrder = { folio: 21, papers: 'queued', kitchen: 'change', missingDepositCents: null, balanceCents: 5000, changeCents: null, isDelivered: false, cashCents: 0 };
  const mesa = { folio: 21, customerName: 'Mesa 3', serviceType: 'dine_in', scheduledFor: null } as const;
  const item = { productId: 'papas', name: 'Papas', quantity: 1, note: null, modifiers: [] };
  const added = { added: [item], removed: [], info: [], isEmpty: false };
  const notice = (patch: Partial<UpdatedOrder> = {}, diff = {}, incoming = 0) => updatedNotice(mesa, { ...added, ...diff }, { ...updated, ...patch }, incoming);

  it('qué se mandó a cocina', () => {
    expect(notice()).toEqual({ kind: 'success', text: 'Mesa 3: cambios guardados. Se mandó a cocina lo agregado.' });
    expect(notice({}, { added: [], removed: [item] }).text).toContain('Se mandó a cocina lo quitado.');
    expect(notice({}, { removed: [item] }).text).toContain('Se mandó a cocina el cambio.');
    expect(notice({ kitchen: 'full' }).text).toContain('Se mandó a cocina la orden completa.');
    expect(notice({ kitchen: 'none', papers: 'none' })).toEqual({ kind: 'success', text: 'Mesa 3: cambios guardados.' });
  });

  it('cobrado en el mismo paso', () => {
    expect(notice({ balanceCents: 0 }, {}, 5000).text).toBe('Mesa 3: cobrado. Se mandó a cocina lo agregado.');
    expect(notice({}, {}, 5000).text).toBe('Mesa 3: se cobraron $50.00. Resta $50.00. Se mandó a cocina lo agregado.');
  });

  it('lo que falta por hacer se queda hasta cerrarlo', () => {
    expect(notice({ cashCents: 4000 })).toEqual({ kind: 'warning', text: 'Mesa 3: cambios guardados. Se mandó a cocina lo agregado. Saca $40.00 del cajón.' });
    expect(notice({ papers: 'unconfigured' }).text).toBe('Mesa 3: cambios guardados. No hay impresora elegida: avisa a cocina.');
    expect(notice({ papers: 'failed', cashCents: 4000 }).text).toBe('Mesa 3: cambios guardados. Saca $40.00 del cajón. No se pudo imprimir: avisa a cocina y abre el cajón con la llave.');
    expect(notice({ papers: 'failed', kitchen: 'none', changeCents: 0 }).text).toBe('Mesa 3: cambios guardados. No se pudo imprimir: abre el cajón con la llave.');
    expect(notice({ missingDepositCents: 10000 }).text).toContain('Falta el anticipo: el mínimo es $100.00.');
  });
});

it('el nombre por omisión no se captura como si alguien lo hubiera escrito', () => {
  expect(editOrder(order({ customerName: 'Mostrador' })).customerName).toBeUndefined();
  expect(emptyDraft('x').items).toEqual([]);
});
