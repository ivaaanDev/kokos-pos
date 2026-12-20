// El pedido en curso, como funciones puras: agregar, cambiar y lo que se enseña de él.
// Los importes de aquí son solo para mostrar, con las mismas cuentas de main (@pos/core). A main viajan ids, cantidades y notas.

import {
  DEFAULT_CUSTOMER, deliveryCharge, formatDate, formatMXN, formatTime, isSellable, normalizeText, ORDER_LIMITS, orderTotal, priceItem, type Order, type ServiceType,
} from '@pos/core';
import { lineCatalog, savedLine, zoneCatalog } from './guardado';
import type { Catalog, CategoryView, ChargedOrder, DeliveryZoneView, ModifierGroupView, ModifierView, OrderDraftInput, ProductView, SavedOrder } from '@pos/contracts';

/** Al editar un pedido guardado, cada renglón lleva su id. */
export type DraftItem = OrderDraftInput['items'][number] & { readonly id?: string };
export type Draft = Omit<OrderDraftInput, 'items'> & { items: DraftItem[] };
/** Lo que se captura en «Datos del pedido». */
export type DraftInfo = Pick<Draft, 'serviceType' | 'customerName' | 'zoneId' | 'deliveryAddress' | 'note' | 'scheduledFor'>;

export interface OptionGroupView {
  readonly group: ModifierGroupView;
  readonly modifiers: readonly ModifierView[];
}

export const SERVICE_LABEL: Readonly<Record<ServiceType, string>> = { dine_in: 'Comer aquí', pickup: 'Pasa a recoger', delivery: 'Domicilio' };

/** El UUID nace con el pedido y no cambia hasta guardarlo o vaciarlo. */
export const emptyDraft = (id: string = crypto.randomUUID()): Draft => ({ id, serviceType: 'pickup', items: [] });

// ---------------------------------------------------------------- catálogo

/** Lo que se puede vender ahora, en orden alfabético. Con texto, busca en todas las categorías. */
export function sellableProducts(catalog: Catalog, categoryId: string | null, search: string): Array<{ product: ProductView; category: CategoryView }> {
  const categories = new Map(catalog.categories.map((c) => [c.id, c]));
  const key = normalizeText(search);
  return catalog.products.flatMap((product) => {
    const category = categories.get(product.categoryId);
    if (!category || !isSellable(product, category)) return [];
    const matches = key === '' ? categoryId === null || categoryId === category.id : normalizeText(product.name).includes(key);
    return matches ? [{ product, category }] : [];
  });
}

/** Categorías con algo que vender. */
export const sellableCategories = (catalog: Catalog): CategoryView[] =>
  catalog.categories.filter((category) => category.active && catalog.products.some((p) => p.categoryId === category.id && p.active));

/** Las opciones de un producto: especialidades primero. Sin grupos vacíos ni desactivados. */
export function optionGroups(catalog: Catalog, product: ProductView): OptionGroupView[] {
  return catalog.groups
    .filter((group) => group.active && group.categoryId === product.categoryId)
    .map((group) => ({ group, modifiers: catalog.modifiers.filter((m) => m.active && m.groupId === group.id) }))
    .filter(({ modifiers }) => modifiers.length > 0)
    .sort((a, b) => Number(b.group.isSpecialty) - Number(a.group.isSpecialty));
}

// ---------------------------------------------------------------- precios para mostrar

export type Choice = ModifierView & { readonly isSpecialty: boolean };

/** Las opciones elegidas, en el orden en que se eligieron: de él depende cuáles especialidades son gratis. */
function chosen(catalog: Catalog, modifierIds: readonly string[]): Choice[] {
  return modifierIds.flatMap((id) => {
    const modifier = catalog.modifiers.find((m) => m.id === id);
    const group = catalog.groups.find((g) => g.id === modifier?.groupId);
    return modifier && group ? [{ ...modifier, isSpecialty: group.isSpecialty }] : [];
  });
}

/** Lo que cuesta una opción: «Gratis» o «+$20.00». */
export const extra = (cents: number): string => (cents === 0 ? 'Gratis' : `+${formatMXN(cents)}`);

export const itemAmount = (catalog: Catalog, product: ProductView, modifierIds: readonly string[], quantity: number): number =>
  priceItem(product, chosen(catalog, modifierIds), quantity).amountCents;

/** Lo que dice cada mosaico: lo que se cobra si ya está elegido, o lo que costaría elegirlo ahora. */
export function optionDetail(catalog: Catalog, product: ProductView, modifierIds: readonly string[], modifier: ModifierView): string {
  const after = modifierIds.includes(modifier.id) ? modifierIds : [...modifierIds, modifier.id];
  return extra(priceItem(product, chosen(catalog, after), 1).modifiers.find((m) => m.id === modifier.id)?.priceCents ?? modifier.priceCents);
}

/** «2 de 3 gratis · la extra $20.00» y, al pasarse, «3 de 3 gratis · 1 extra +$20.00». */
export function specialtyCounter(catalog: Catalog, product: ProductView, modifierIds: readonly string[]): string {
  const { freeSpecialties: free, extraSpecialtyPriceCents: price } = product;
  if (price === 0) return 'Sin costo extra';
  const count = chosen(catalog, modifierIds).filter((m) => m.isSpecialty).length;
  const over = Math.max(0, count - free);
  if (free === 0) return over === 0 ? `Cada una ${formatMXN(price)}` : `${over} ${over === 1 ? 'extra' : 'extras'} +${formatMXN(over * price)}`;
  const used = `${Math.min(count, free)} de ${free} gratis`;
  return over === 0 ? `${used} · la extra ${formatMXN(price)}` : `${used} · ${over} ${over === 1 ? 'extra' : 'extras'} +${formatMXN(over * price)}`;
}

export interface DraftLine {
  readonly name: string;
  readonly quantity: number;
  readonly details: readonly string[];
  readonly amountCents: number;
}

export interface PricedLine {
  readonly item: DraftItem;
  readonly name: string;
  readonly modifiers: readonly Choice[];
  readonly amountCents: number;
  readonly chargesDelivery: boolean;
}

/** Cada renglón con sus precios: los congelados si ya estaba en `base`, el pedido guardado; si no, los de hoy. */
export function pricedLines(catalog: Catalog, draft: Draft, base: Order | null = null): PricedLine[] {
  return draft.items.map((item) => {
    const saved = savedLine(base, item);
    const source = saved ? lineCatalog(catalog, saved) : { catalog, product: catalog.products.find((p) => p.id === item.productId) };
    if (!source.product) return { item, name: 'Producto que ya no existe', modifiers: [], amountCents: 0, chargesDelivery: false };
    const { modifiers, amountCents } = priceItem(source.product, chosen(source.catalog, item.modifierIds), item.quantity);
    return { item, name: source.product.name, modifiers, amountCents, chargesDelivery: source.product.chargesDelivery };
  });
}

export interface DraftView {
  readonly lines: readonly DraftLine[];
  readonly delivery: { readonly name: string; readonly detail: string; readonly amountCents: number } | null;
  readonly totalCents: number;
}

export const zoneDetail = (zone: DeliveryZoneView): string => `${formatMXN(zone.costCents)} ${zone.chargeMode === 'per_trip' ? 'por viaje' : 'por artículo'}`;

/** `base`: el pedido guardado que se edita. Sus renglones y su zona conservan lo que costaban. */
export function draftView(today: Catalog, draft: Draft, base: Order | null = null): DraftView {
  const catalog = zoneCatalog(today, base);
  const priced = pricedLines(catalog, draft, base);
  const lines = priced.map(({ item, name, modifiers, amountCents }): DraftLine => {
    const label = (m: Choice) => (m.priceCents === 0 ? m.name : `${m.name} ${extra(m.priceCents)}`);
    const specialties = modifiers.filter((m) => m.isSpecialty).map(label).join(', ');
    return {
      name,
      quantity: item.quantity,
      details: [
        ...(specialties ? [specialties] : []),
        ...modifiers.filter((m) => !m.isSpecialty).map(label),
        ...(item.note ? [`Nota: ${item.note}`] : []),
      ],
      amountCents,
    };
  });
  const zone = draft.serviceType === 'delivery' ? catalog.zones.find((z) => z.id === draft.zoneId) : undefined;
  const delivery = zone && lines.length > 0
    ? {
        name: `Envío a ${zone.name}`,
        detail: zone.chargeMode === 'per_trip' ? 'Por viaje' : 'Por artículo',
        amountCents: deliveryCharge(zone, priced.map(({ item, chargesDelivery }) => ({ quantity: item.quantity, chargesDelivery }))).amountCents,
      }
    : null;
  return { lines, delivery, totalCents: orderTotal(delivery ? [...lines, delivery] : lines) };
}

// ---------------------------------------------------------------- cambios

export const hasRoom = (draft: Draft): boolean => draft.items.length < ORDER_LIMITS.items;

/**
 * Un toque en un producto sin opciones: suma uno al renglón igual, o agrega otro. null si ya no cabe. Nunca suma a un renglón
 * de `base`: ese conserva sus precios de antes.
 */
export function addPlain(draft: Draft, productId: string, base: Order | null = null): Draft | null {
  const index = draft.items.findIndex((i) => !savedLine(base, i) && i.productId === productId && i.modifierIds.length === 0 && !i.note && i.quantity < ORDER_LIMITS.quantity);
  const same = draft.items[index];
  if (same) return putItem(draft, index, { ...same, quantity: same.quantity + 1 });
  return hasRoom(draft) ? putItem(draft, null, { productId, quantity: 1, modifierIds: [] }) : null;
}

/** Agrega al final con `index` null; si no, cambia ese renglón, o lo quita con `item` null. */
export function putItem(draft: Draft, index: number | null, item: DraftItem | null): Draft {
  const items = index === null
    ? [...draft.items, ...(item ? [item] : [])]
    : draft.items.flatMap((old, i) => (i !== index ? [old] : item ? [old.id === undefined ? item : { ...item, id: old.id }] : []));
  return { ...draft, items };
}

const text = (value: string | undefined): string | undefined => value?.trim() || undefined;

/** Cada entrega conserva solo lo suyo: comer aquí no lleva zona, dirección ni fecha; recoger, ni zona ni dirección. */
export function setInfo(draft: Draft, info: DraftInfo): Draft {
  const isDelivery = info.serviceType === 'delivery';
  return {
    id: draft.id,
    serviceType: info.serviceType,
    customerName: text(info.customerName),
    zoneId: isDelivery ? info.zoneId : undefined,
    deliveryAddress: isDelivery ? text(info.deliveryAddress) : undefined,
    note: text(info.note),
    scheduledFor: info.serviceType === 'dine_in' ? undefined : info.scheduledFor,
    items: draft.items,
  };
}

// ---------------------------------------------------------------- textos

export const customerLabel = (draft: Draft): string => text(draft.customerName) ?? DEFAULT_CUSTOMER;

/** «Domicilio, Centro · sáb 19 dic 2026, 2:00 p. m.» */
export function infoDetail(catalog: Catalog, draft: Draft): string {
  const zone = catalog.zones.find((z) => z.id === draft.zoneId);
  const service = zone ? `${SERVICE_LABEL[draft.serviceType]}, ${zone.name}` : SERVICE_LABEL[draft.serviceType];
  return draft.scheduledFor ? `${service} · ${formatDate(draft.scheduledFor)}, ${formatTime(draft.scheduledFor)}` : service;
}

type Kind = 'mesa' | 'comanda' | 'encargo';
const kindOf = (draft: Draft): Kind => (draft.serviceType === 'dine_in' ? 'mesa' : draft.scheduledFor ? 'encargo' : 'comanda');

export const saveLabel = (draft: Draft): string => `Guardar ${kindOf(draft)}`;

/** Lo que se avisa al guardar. Solo se queda hasta cerrarlo si falta algo por hacer. */
export function savedNotice(draft: Draft, saved: SavedOrder): { kind: 'success' | 'warning'; text: string } {
  const kind = kindOf(draft);
  const done = kind === 'mesa'
    ? `${customerLabel(draft)} guardada. Pedido ${saved.folio}.`
    : `${kind === 'encargo' ? 'Encargo' : 'Pedido'} ${saved.folio} guardado.`;
  const missing = [
    ...(saved.missingDepositCents === null ? [] : [`Sin anticipo: el mínimo es ${formatMXN(saved.missingDepositCents)}.`]),
    ...(saved.papers === 'unconfigured' ? ['No salió la orden de cocina: no hay impresora elegida.'] : []),
    ...(saved.papers === 'failed' ? ['No salió la orden de cocina.'] : []),
  ];
  return { kind: missing.length > 0 ? 'warning' : 'success', text: [done, ...missing].join(' ') };
}

/** Lo que se avisa al cobrar. El cambio no va aquí: queda en grande en el panel del pedido. */
export function chargedNotice(draft: Draft, charged: ChargedOrder, incomingCents: number): { kind: 'success' | 'warning'; text: string } {
  const name = `${draft.scheduledFor ? 'Encargo' : 'Pedido'} ${charged.folio}`;
  const done = charged.balanceCents === 0
    ? `${name} cobrado.`
    : `${name} guardado con ${formatMXN(incomingCents)}. Resta ${formatMXN(charged.balanceCents)}.`;
  const missing = charged.papers === 'unconfigured' ? ' No hay impresora elegida: no salió nada.' : charged.papers === 'failed' ? ' No se pudo imprimir.' : '';
  return { kind: missing ? 'warning' : 'success', text: done + missing };
}
