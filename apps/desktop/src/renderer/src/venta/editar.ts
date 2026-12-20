// Editar un pedido guardado, como funciones puras: de pedido a borrador, qué cambió y lo que se avisa.

import {
  DEFAULT_CUSTOMER, formatMXN, kitchenDiff, orderBalance, splitRefund, type KitchenDiff, type KitchenInfo, type KitchenItem, type KitchenOrder, type Order,
  type Payment, type Refundable,
} from '@pos/core';
import type { Catalog, EditDraftInput, KitchenState, UpdatedOrder } from '@pos/contracts';
import { orderName } from '../comandas/lista';
import { customerLabel, draftView, pricedLines, type Draft } from './draft';
import { savedLine, zoneCatalog } from './guardado';

export type EditOrder = EditDraftInput['order'];

/** El pedido guardado, como se captura. */
export function editOrder(order: Order): EditOrder {
  return {
    id: order.id,
    serviceType: order.serviceType,
    customerName: order.customerName === DEFAULT_CUSTOMER ? undefined : order.customerName,
    zoneId: order.lines.find((line) => line.kind === 'delivery')?.zoneId,
    deliveryAddress: order.deliveryAddress ?? undefined,
    note: order.note ?? undefined,
    scheduledFor: order.scheduledFor ?? undefined,
    items: order.lines.flatMap((line) => (line.kind === 'product'
      ? [{ id: line.id, productId: line.productId, quantity: line.quantity, modifierIds: line.modifiers.map((m) => m.modifierId), note: line.note ?? undefined }]
      : [])),
  };
}

/** El UUID de un renglón nuevo nace al agregarlo, y no cambia en los reintentos. */
export const withIds = (draft: Draft): EditOrder => ({ ...draft, items: draft.items.map((item) => ({ ...item, id: item.id ?? crypto.randomUUID() })) });

const content = (draft: Draft): string => JSON.stringify([
  draft.serviceType, customerLabel(draft), draft.zoneId ?? null, draft.deliveryAddress ?? null, draft.note ?? null, draft.scheduledFor ?? null,
  draft.items.map((item) => [item.id, item.quantity, item.note ?? null, ...item.modifierIds]),
]);

/** ¿Hay algo que guardar? También lo que a cocina no le importa, como un renglón quitado y vuelto a poner con el precio de hoy. */
export const hasChanges = (base: Order, draft: Draft): boolean => content(draft) !== content(editOrder(base));

/** Lo que cambió, para cocina. La misma cuenta que hace main para el papel. */
export function editDiff(today: Catalog, base: Order, draft: Draft): KitchenDiff {
  const catalog = zoneCatalog(today, base);
  const zone = draft.serviceType === 'delivery' ? catalog.zones.find((z) => z.id === draft.zoneId) : undefined;
  const after: KitchenOrder = {
    serviceType: draft.serviceType,
    customerName: customerLabel(draft),
    deliveryAddress: draft.deliveryAddress ?? null,
    note: draft.note ?? null,
    scheduledFor: draft.scheduledFor ?? null,
    lines: [
      ...pricedLines(catalog, draft, base).map(({ item, name, modifiers }) => ({
        kind: 'product' as const, productId: item.productId, name, quantity: item.quantity, note: item.note ?? null,
        modifiers: modifiers.map((m) => ({ modifierId: m.id, name: m.name, isSpecialty: m.isSpecialty })),
      })),
      ...(zone ? [{ kind: 'delivery' as const, name: zone.name }] : []),
    ],
  };
  return kitchenDiff(base, after);
}

export interface EditView {
  readonly totalCents: number;
  readonly paidCents: number;
  /** Lo que falta cobrar. */
  readonly owedCents: number;
  /** Lo que hay que devolver, porque ya pagó más de lo que cuesta. */
  readonly giveBackCents: number;
  /** De qué pagos sale. */
  readonly refunds: ReadonlyArray<Refundable<Payment>>;
}

export function editView(catalog: Catalog, base: Order, draft: Draft): EditView {
  const { totalCents } = draftView(catalog, draft, base);
  const { paidCents, balanceCents } = orderBalance(totalCents, base.payments);
  const giveBackCents = Math.max(0, -balanceCents);
  return { totalCents, paidCents, owedCents: Math.max(0, balanceCents), giveBackCents, refunds: splitRefund(base.payments, giveBackCents) };
}

// ---------------------------------------------------------------- textos

type Placed = Pick<Order, 'scheduledFor'>;

/** Al guardar, ¿cocina recibe algo? Un encargo que nunca se ha mandado se manda después. `after`: cómo queda. */
export const tellsKitchen = (kitchen: KitchenState, after: { readonly scheduledFor?: string | undefined }): boolean => kitchen !== 'never' || !after.scheduledFor;

/** Lo que dice cada renglón que no está como se guardó, o null. */
export function lineMark(base: Order, item: Draft['items'][number], toKitchen: boolean): string | null {
  const saved = savedLine(base, item);
  const pending = toKitchen ? 'sin mandar a cocina' : 'sin guardar';
  if (!saved) return `Agregado, ${pending}`;
  const isSame = saved.quantity === item.quantity && saved.note === (item.note ?? null)
    && JSON.stringify(saved.modifiers.map((m) => m.modifierId)) === JSON.stringify(item.modifierIds);
  return isSame ? null : `Cambiado, ${pending}`;
}

const INFO: Readonly<Record<KitchenInfo, string>> = {
  service: 'la entrega', customer: 'el nombre', zone: 'la zona', address: 'la dirección', schedule: 'la fecha de entrega', note: 'la nota',
};
const and = (words: readonly string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} y ${words.at(-1)}`);
const list = (items: readonly KitchenItem[]): string =>
  (items.length <= 2 ? and(items.map((item) => `${item.quantity} ${item.name}`)) : `${items.reduce((sum, item) => sum + item.quantity, 0)} productos`);

/** «Agregaste 1 Papas francesas a Mesa 3. Cocina todavía no lo recibe.» */
export function unsavedText(base: Order, diff: KitchenDiff, toKitchen: boolean): string {
  const name = orderName(base);
  const to = name.startsWith('encargo') || name.startsWith('pedido') ? `al ${name}` : `a ${name}`;
  const done = [
    ...(diff.added.length > 0 ? [`Agregaste ${list(diff.added)} ${to}.`] : []),
    ...(diff.removed.length > 0 ? [`Quitaste ${list(diff.removed)}.`] : []),
    ...(diff.info.length > 0 ? [`Cambiaste ${and(diff.info.map((key) => INFO[key]))}.`] : []),
  ];
  if (done.length === 0) return 'Cambiaste el pedido.';
  return [...done, ...(toKitchen ? ['Cocina todavía no lo recibe.'] : [])].join(' ');
}

/** Lo que se avisa al guardar la edición. Se queda hasta cerrarlo si falta algo por hacer. */
export function updatedNotice(
  order: Parameters<typeof orderName>[0] & Placed, diff: KitchenDiff, updated: UpdatedOrder, incomingCents: number,
): { readonly kind: 'success' | 'warning'; readonly text: string } {
  const raw = orderName(order);
  const name = raw.charAt(0).toLocaleUpperCase('es-MX') + raw.slice(1);
  const problem = updated.papers === 'unconfigured' ? 'No hay impresora elegida' : updated.papers === 'failed' ? 'No se pudo imprimir' : null;
  const done = incomingCents === 0
    ? `${name}: cambios guardados.`
    : updated.balanceCents > 0
      ? `${name}: se cobraron ${formatMXN(incomingCents)}. Resta ${formatMXN(updated.balanceCents)}.`
      : updated.isDelivered ? `${name}: cobrado y entregado.` : `${name}: cobrado.`;
  const onlyAdded = diff.removed.length + diff.info.length === 0;
  const onlyRemoved = diff.added.length + diff.info.length === 0;
  const sent = updated.papers !== 'queued' || updated.kitchen === 'none' ? []
    : updated.kitchen === 'full' ? ['Se mandó a cocina la orden completa.']
      : [`Se mandó a cocina ${onlyAdded ? 'lo agregado' : onlyRemoved ? 'lo quitado' : 'el cambio'}.`];
  const usesDrawer = updated.cashCents > 0 || updated.changeCents !== null;
  const missing = [
    ...(updated.cashCents > 0 ? [`Saca ${formatMXN(updated.cashCents)} del cajón.`] : []),
    ...(updated.missingDepositCents === null ? [] : [`Falta el anticipo: el mínimo es ${formatMXN(updated.missingDepositCents)}.`]),
    ...(problem === null ? [] : [`${problem}${updated.kitchen === 'none' ? '' : ': avisa a cocina'}${usesDrawer ? `${updated.kitchen === 'none' ? ':' : ' y'} abre el cajón con la llave` : ''}.`]),
  ];
  return { kind: missing.length > 0 ? 'warning' : 'success', text: [done, ...sent, ...missing].join(' ') };
}
