// Qué le falta saber a cocina cuando se edita un pedido (REGLAS-NEGOCIO, «Impresión»). Funciones puras: main las usa para el
// papel y la ventana, para decir qué se agregó o se quitó.

import type { Order, OrderModifier, ProductLine, ServiceType } from './order';

export type KitchenItem = Pick<ProductLine, 'productId' | 'name' | 'quantity' | 'note'> & {
  readonly modifiers: ReadonlyArray<Pick<OrderModifier, 'modifierId' | 'name' | 'isSpecialty'>>;
};

/** Lo que cocina ve de un pedido. Un `Order` lo cumple; la ventana arma uno con lo que se está editando. */
export type KitchenOrder = Pick<Order, 'customerName' | 'deliveryAddress' | 'note' | 'scheduledFor'> & {
  readonly serviceType: ServiceType;
  readonly lines: ReadonlyArray<(KitchenItem & { readonly kind: 'product' }) | { readonly kind: 'delivery'; readonly name: string }>;
};

/** Los datos del pedido que le sirven a cocina. */
export type KitchenInfo = 'service' | 'customer' | 'zone' | 'address' | 'schedule' | 'note';

export interface KitchenDiff {
  readonly added: readonly KitchenItem[];
  readonly removed: readonly KitchenItem[];
  readonly info: readonly KitchenInfo[];
  /** Cocina no tiene que enterarse de nada. Un cambio de precio, por ejemplo. */
  readonly isEmpty: boolean;
}

/** Lo mismo para cocina: producto, opciones y nota. El orden en que se eligieron las opciones no cuenta. */
const keyOf = (item: KitchenItem): string => JSON.stringify([item.productId, item.modifiers.map((m) => m.modifierId).sort(), item.note]);

function pieces(order: KitchenOrder): Map<string, KitchenItem> {
  const found = new Map<string, KitchenItem>();
  for (const line of order.lines) {
    if (line.kind !== 'product') continue;
    const key = keyOf(line);
    found.set(key, { ...line, quantity: line.quantity + (found.get(key)?.quantity ?? 0) });
  }
  return found;
}

/** Lo que hay de más en `left`: todo lo que no está en `right`, o las piezas de diferencia. */
const surplus = (left: ReadonlyMap<string, KitchenItem>, right: ReadonlyMap<string, KitchenItem>): KitchenItem[] =>
  [...left].flatMap(([key, item]) => {
    const quantity = item.quantity - (right.get(key)?.quantity ?? 0);
    return quantity > 0 ? [{ ...item, quantity }] : [];
  });

export const zoneOf = (order: KitchenOrder): string | null => order.lines.find((line) => line.kind === 'delivery')?.name ?? null;

/**
 * Se cuenta por piezas iguales, no por renglón: de 2 a 3 es «agregado 1»; cambiar una opción o la nota es quitar lo anterior y
 * agregar lo nuevo; quitar un renglón y volver a ponerlo igual no es nada.
 */
export function kitchenDiff(before: KitchenOrder, after: KitchenOrder): KitchenDiff {
  const old = pieces(before);
  const now = pieces(after);
  const added = surplus(now, old);
  const removed = surplus(old, now);
  const isDelivery = after.serviceType === 'delivery';
  const info: KitchenInfo[] = [
    ...(before.serviceType !== after.serviceType ? ['service' as const] : []),
    ...(before.customerName !== after.customerName ? ['customer' as const] : []),
    // Sin domicilio ya no hay zona ni dirección: lo dice el cambio de servicio.
    ...(isDelivery && zoneOf(before) !== zoneOf(after) ? ['zone' as const] : []),
    ...(isDelivery && before.deliveryAddress !== after.deliveryAddress ? ['address' as const] : []),
    ...(before.scheduledFor !== after.scheduledFor ? ['schedule' as const] : []),
    ...(before.note !== after.note ? ['note' as const] : []),
  ];
  return { added, removed, info, isEmpty: added.length + removed.length + info.length === 0 };
}
