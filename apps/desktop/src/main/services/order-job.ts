// Qué se imprime de un pedido, según REGLAS-NEGOCIO, «Impresión». Los papeles salen siempre de buildReceipt (ADR-005).

import { deliveryCharge, kitchenDiff, orderBalance, orderTotal, priceItem, type Order, type OrderModifier, type ProductLine } from '@pos/core';
import type { KitchenState, PrintJob } from '../devices/printer';
import { buildReceipt } from './receipt';

/**
 * Un pedido recién guardado, con los pagos de ese momento:
 *   - cocina siempre, salvo un encargo: ese se manda a mano el día de la entrega;
 *   - ticket, según la casilla del cobro;
 *   - cajón, si entró efectivo, con o sin ticket y aunque el pago sea mixto.
 */
export function newOrderJob(order: Order, { printTicket }: { readonly printTicket: boolean }): PrintJob {
  return {
    label: `Pedido ${order.folio}`,
    ticket: printTicket ? buildReceipt(order, { paper: 'ticket' }) : null,
    kitchen: order.scheduledFor === null ? buildReceipt(order, { paper: 'cocina', printedAt: order.createdAt }) : null,
    drawer: order.payments.some((p) => p.kind === 'payment' && p.method === 'cash'),
    order: { id: order.id, isReprint: false, revision: order.kitchenRevision },
  };
}

/**
 * Un pedido guardado sin cobrar: cocina y, si es a domicilio, el ticket «POR COBRAR» para el repartidor. Nunca abre el
 * cajón. null en un encargo: sus papeles salen con «Mandar a cocina» (E2).
 */
export function savedOrderJob(order: Order): PrintJob | null {
  return order.scheduledFor === null ? newOrderJob(order, { printTicket: order.serviceType === 'delivery' }) : null;
}

/**
 * La orden de cocina, completa: «Mandar a cocina» y, con `isReprint`, «Reimprimir cocina». Al mandar un domicilio por
 * primera vez sale también el ticket que se lleva el repartidor. Nunca abre el cajón.
 */
export function kitchenJob(order: Order, { isReprint, printedAt }: { readonly isReprint: boolean; readonly printedAt: string }): PrintJob {
  const owes = orderBalance(orderTotal(order.lines), order.payments).balanceCents > 0;
  const needsTicket = !isReprint && order.serviceType === 'delivery' && (order.scheduledFor !== null || owes);
  return {
    label: `Pedido ${order.folio}`,
    ticket: needsTicket ? buildReceipt(order, { paper: 'ticket' }) : null,
    kitchen: buildReceipt(order, { paper: 'cocina', reprint: isReprint, printedAt }),
    drawer: false,
    order: { id: order.id, isReprint, revision: order.kitchenRevision },
  };
}

/** El cobro del saldo: ticket según la casilla y cajón si entró efectivo. Cocina ya tiene su orden. */
export function collectedJob(order: Order, { printTicket, hasCash }: { readonly printTicket: boolean; readonly hasCash: boolean }): PrintJob {
  return {
    label: `Pedido ${order.folio}`,
    ticket: printTicket ? buildReceipt(order, { paper: 'ticket' }) : null,
    kitchen: null,
    drawer: hasCash,
    order: { id: order.id, isReprint: false, revision: order.kitchenRevision },
  };
}

/** El ticket del cliente otra vez, con los pagos de ahora. Sin cocina y sin cajón, aunque se haya pagado en efectivo. */
export function reprintTicketJob(order: Order): PrintJob {
  return {
    label: `Pedido ${order.folio}`,
    ticket: buildReceipt(order, { paper: 'ticket', reprint: true }),
    kitchen: null,
    drawer: false,
    order: { id: order.id, isReprint: true, revision: order.kitchenRevision },
  };
}

/** «Imprimir cuenta»: no es un comprobante, así que no se anota como ticket. Nunca abre el cajón. */
export function billJob(order: Order): PrintJob {
  return { label: `Cuenta del pedido ${order.folio}`, ticket: buildReceipt(order, { paper: 'cuenta' }), kitchen: null, drawer: false, order: null };
}

/** Un pedido cancelado: «CANCELADO» en cocina, si ya tenía la orden, y el cajón si se devuelve efectivo. */
export function cancelledJob(
  order: Order, { tellKitchen, hasCash, printedAt }: { readonly tellKitchen: boolean; readonly hasCash: boolean; readonly printedAt: string },
): PrintJob {
  return {
    label: `Pedido ${order.folio}`,
    ticket: null,
    kitchen: tellKitchen ? buildReceipt(order, { paper: 'cocina', printedAt }) : null,
    drawer: hasCash,
    order: { id: order.id, isReprint: false, revision: order.kitchenRevision },
  };
}

export interface EditedJob {
  readonly job: PrintJob;
  /** Qué recibe cocina: solo el cambio, la orden completa o nada. */
  readonly kitchen: 'change' | 'full' | 'none';
}

/**
 * Un pedido editado. `state` es lo que cocina tenía ANTES de guardar:
 *   - ya salió o está en espera: solo lo que cambió, detrás de la orden;
 *   - le falta un cambio anterior: la orden completa, con «REIMPRESIÓN»;
 *   - nunca salió: completa, salvo un encargo, que se manda a mano.
 * `printTicket` es la casilla del cobro; null si no se cobró. Sin cobro sale otro ticket solo en un domicilio que ya se había
 * mandado y cambió lo que resta (el repartidor trae el anterior), o que antes no era a domicilio.
 */
export function editedJob(
  before: Order, order: Order,
  { state, printTicket, hasCash, printedAt }: {
    readonly state: KitchenState; readonly printTicket: boolean | null; readonly hasCash: boolean; readonly printedAt: string;
  },
): EditedJob {
  const isEmpty = kitchenDiff(before, order).isEmpty;
  const kitchen = isEmpty || (state === 'never' && order.scheduledFor !== null) ? 'none' : state === 'out' || state === 'pending' ? 'change' : 'full';
  const owed = (o: Order): number => orderBalance(orderTotal(o.lines), o.payments).balanceCents;
  const needsTicket = printTicket ?? (order.serviceType === 'delivery' && (state === 'never'
    ? kitchen === 'full'
    : owed(before) !== owed(order) || before.serviceType !== 'delivery'));
  const isReprint = kitchen === 'full' && state === 'outdated';
  return {
    kitchen,
    job: {
      label: `Pedido ${order.folio}`,
      ticket: needsTicket ? buildReceipt(order, { paper: 'ticket' }) : null,
      kitchen: kitchen === 'none' ? null : buildReceipt(order, kitchen === 'change' ? { paper: 'cambio', before, printedAt } : { paper: 'cocina', reprint: isReprint, printedAt }),
      drawer: hasCash,
      order: { id: order.id, isReprint, revision: order.kitchenRevision, isChange: kitchen === 'change' },
    },
  };
}

// ---------------------------------------------------------------- pedido de ejemplo

const specialty = (name: string): OrderModifier => ({ modifierId: name, name, isSpecialty: true, priceCents: 0 });
const extra = (name: string, priceCents: number): OrderModifier => ({ modifierId: name, name, isSpecialty: false, priceCents });

function sampleLine(
  product: { name: string; priceCents: number; chargesDelivery: boolean; freeSpecialties: number; extraSpecialtyPriceCents: number },
  quantity: number, modifiers: readonly OrderModifier[], note: string | null,
): ProductLine {
  const { priceCents, ...rest } = product;
  const priced = priceItem(product, modifiers, quantity);
  return {
    kind: 'product', id: product.name, productId: product.name, ...rest, unitPriceCents: priceCents, quantity, modifiers: priced.modifiers, amountCents: priced.amountCents, note,
  };
}

/** Un pedido inventado para Diagnóstico. No se guarda: existe solo en memoria. Lleva de todo lo que puede salir mal en papel. */
export function sampleOrder(folio: number, at: Date): Order {
  const createdAt = at.toISOString();
  const pizza = { name: 'Pizza familiar', priceCents: 22_000, chargesDelivery: true, freeSpecialties: 2, extraSpecialtyPriceCents: 2_500 };
  const drink = { name: 'Refresco de 2 litros', priceCents: 4_500, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0 };
  const items = [
    sampleLine(
      pizza, 2,
      [specialty('Piña'), specialty('Jamón'), specialty('Champiñón'), extra('Orilla de queso', 3_500)],
      'Una bien cocida y la otra “normal”, sin cebolla 🚫🧅',
    ),
    sampleLine(drink, 1, [], null),
  ];
  const zone = { costCents: 4_000, chargeMode: 'per_trip' } as const;
  const charge = deliveryCharge(zone, items);
  const totalCents = items.reduce((sum, item) => sum + item.amountCents, charge.amountCents);
  return {
    id: 'ejemplo',
    branchId: 'ejemplo',
    deviceId: 'ejemplo',
    businessDate: createdAt.slice(0, 10),
    folio,
    serviceType: 'delivery',
    customerName: 'PRUEBA, no es una venta',
    deliveryAddress: 'Calle Hidalgo 14, portón verde frente a la primaria',
    note: 'Koko’s — toca el timbre… 🙏',
    scheduledFor: null,
    deliveredAt: null,
    cancelledAt: null,
    cancelReason: null,
    operatorId: 'ejemplo',
    createdAt,
    lines: [...items, { kind: 'delivery', id: 'envio', zoneId: 'centro', name: 'Centro', chargeMode: zone.chargeMode, unitPriceCents: zone.costCents, ...charge }],
    payments: [{
      id: 'pago', kind: 'payment', method: 'cash', amountCents: totalCents, receivedCents: Math.ceil(totalCents / 10_000) * 10_000, createdAt, operatorId: 'ejemplo',
    }],
  };
}
