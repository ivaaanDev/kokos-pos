// Qué se imprime de un pedido, según REGLAS-NEGOCIO, «Impresión». Los papeles salen siempre de buildReceipt (ADR-005).

import { deliveryCharge, priceItem, type Order, type OrderModifier, type ProductLine } from '@pos/core';
import type { PrintJob } from '../devices/printer';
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
    kitchen: order.scheduledFor === null ? buildReceipt(order, { paper: 'cocina' }) : null,
    drawer: order.payments.some((p) => p.kind === 'payment' && p.method === 'cash'),
    order: { id: order.id, isReprint: false },
  };
}

/**
 * Un pedido guardado sin cobrar: cocina y, si es a domicilio, el ticket «POR COBRAR» para el repartidor. Nunca abre el
 * cajón. null en un encargo: sus papeles salen con «Mandar a cocina» (E2).
 */
export function savedOrderJob(order: Order): PrintJob | null {
  return order.scheduledFor === null ? newOrderJob(order, { printTicket: order.serviceType === 'delivery' }) : null;
}

/** Solo la orden de cocina, completa: «Mandar a cocina» y, con `isReprint`, «Reimprimir cocina». Nunca abre el cajón. */
export function kitchenJob(order: Order, { isReprint }: { readonly isReprint: boolean }): PrintJob {
  return {
    label: `Pedido ${order.folio}`,
    ticket: null,
    kitchen: buildReceipt(order, { paper: 'cocina', reprint: isReprint }),
    drawer: false,
    order: { id: order.id, isReprint },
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
