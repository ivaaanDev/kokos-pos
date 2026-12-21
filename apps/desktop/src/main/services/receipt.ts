// La única fuente de los papeles de un pedido (ADR-005): ticket del cliente, cuenta y orden de cocina, originales y
// reimpresos. Función pura sobre el pedido leído de la base (OrderService.get). Devuelve renglones: `layout()` los acomoda
// en 48 columnas y la C2 los convierte a ESC/POS, con sus cortes y el cajón.

import {
  businessDate,
  formatDate,
  formatMXN,
  formatTime,
  kitchenDiff,
  orderBalance,
  orderTotal,
  paymentStatus,
  type KitchenInfo,
  type KitchenItem,
  type Order,
  type OrderLine,
  type PaymentMethod,
  type ServiceType,
  zoneOf,
} from '@pos/core';
import type { TicketLine } from '../devices/escpos';

export type ReceiptOptions =
  | { readonly paper: 'ticket'; readonly reprint?: boolean }
  /** `printedAt`: cuándo se imprime (ISO). Si el pedido es de otro día, el papel lo dice: su folio se repite. */
  | { readonly paper: 'cocina'; readonly printedAt: string; readonly reprint?: boolean }
  /** «Imprimir cuenta»: lo que se debe, sin cobrar. */
  | { readonly paper: 'cuenta' }
  /** Solo lo que cocina no sabe de una edición. `before`: el pedido antes de ella. */
  | { readonly paper: 'cambio'; readonly printedAt: string; readonly before: Order };

const BUSINESS_NAME = "KOKO'S PIZZA";
const SERVICE: Readonly<Record<ServiceType, string>> = { dine_in: 'COMER AQUÍ', pickup: 'PASA A RECOGER', delivery: 'DOMICILIO' };
const METHOD: Readonly<Record<PaymentMethod, string>> = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia' };

const SEPARATOR: TicketLine = { separator: true };
const title = (text: string): TicketLine => ({ text, center: true, bold: true });
const bigTitle = (text: string): TicketLine => ({ text, center: true, bold: true, double: true });
const bold = (text: string): TicketLine => ({ text, bold: true });
const big = (text: string): TicketLine => ({ text, bold: true, double: true });
const upper = (text: string): string => text.toLocaleUpperCase('es-MX');

export function buildReceipt(order: Order, options: ReceiptOptions): TicketLine[] {
  if (options.paper === 'cambio') return kitchenChange(options.before, order, options.printedAt);
  const reprint = options.paper !== 'cuenta' && options.reprint === true;
  const marks = [
    ...(reprint ? [title('REIMPRESIÓN')] : []),
    ...(order.cancelledAt !== null ? [bigTitle('CANCELADO')] : []),
  ];
  return options.paper === 'cocina' ? kitchen(order, marks, options.printedAt) : customer(order, marks, options.paper === 'cuenta');
}

// ---------------------------------------------------------------- ticket del cliente y cuenta

function customer(order: Order, marks: readonly TicketLine[], isBill: boolean): TicketLine[] {
  return [
    bigTitle(BUSINESS_NAME),
    ...(isBill ? [title('CUENTA, no es comprobante de pago')] : []),
    ...marks,
    title(SERVICE[order.serviceType]),
    { text: `Folio ${order.folio} · ${formatDate(order.createdAt)}, ${formatTime(order.createdAt)}`, center: true },
    SEPARATOR,
    ...scheduled(order),
    bold(order.customerName),
    ...delivery(order),
    ...(order.note ? [{ text: `Nota: ${order.note}` }] : []),
    SEPARATOR,
    ...order.lines.flatMap(customerItem),
    SEPARATOR,
    ...money(order),
    SEPARATOR,
    { text: '¡Gracias por su preferencia!', center: true },
  ];
}

function customerItem(line: OrderLine): TicketLine[] {
  // El envío va sin cantidad (DISENO, «Venta y cobro»).
  if (line.kind === 'delivery') return [{ left: `Envío ${line.name}`, right: formatMXN(line.amountCents) }];
  const specialties = line.modifiers.filter((m) => m.isSpecialty);
  const paid = specialties.filter((m) => m.priceCents > 0).length;
  const each = line.quantity > 1 ? ' c/u' : '';
  return [
    { left: `${line.quantity} x ${line.name}`, right: formatMXN(line.amountCents) },
    ...(specialties.length > 0 ? [{ text: `- ${specialties.map((m) => m.name).join(', ')}` }] : []),
    ...(paid === 1 ? [{ text: `+ 1 especialidad extra ${formatMXN(line.extraSpecialtyPriceCents)}${each}` }] : []),
    ...(paid > 1 ? [{ text: `+ ${paid} especialidades extra ${formatMXN(line.extraSpecialtyPriceCents)} c/u` }] : []),
    ...line.modifiers.filter((m) => !m.isSpecialty)
      .map((m) => ({ text: m.priceCents > 0 ? `+ ${m.name} ${formatMXN(m.priceCents)}${each}` : `+ ${m.name}` })),
    ...(line.note ? [{ text: `* Nota: ${line.note}` }] : []),
  ];
}

/** Total, cada pago o reembolso y lo que falta. Lo que falta va en grande: es lo que cobra el repartidor. */
function money(order: Order): TicketLine[] {
  const totalCents = orderTotal(order.lines);
  const { paidCents, balanceCents } = orderBalance(totalCents, order.payments);
  const cancelled = order.cancelledAt !== null;
  const deposit = !cancelled && paymentStatus(totalCents, order.payments) === 'partial';

  const lines: TicketLine[] = [{ left: 'TOTAL', right: formatMXN(totalCents), bold: true, double: true }];
  for (const p of order.payments) {
    const refund = p.kind === 'refund';
    const label = [
      ...(refund ? ['Reembolso'] : deposit ? ['Anticipo'] : []),
      METHOD[p.method],
      ...(businessDate(p.createdAt) === order.businessDate ? [] : [formatDate(p.createdAt)]),
    ].join(' · ');
    lines.push({ left: label, right: formatMXN(refund ? -p.amountCents : p.amountCents) });
    if (p.receivedCents !== null) {
      lines.push({ text: `Recibido ${formatMXN(p.receivedCents)} · Cambio ${formatMXN(p.receivedCents - p.amountCents)}` });
    }
  }
  if (cancelled) return lines;
  if (order.payments.length > 0) lines.push(bold(`Pagado ${formatMXN(paidCents)} · Resta ${formatMXN(balanceCents)}`));
  if (balanceCents > 0) lines.push({ left: 'POR COBRAR', right: formatMXN(balanceCents), bold: true, double: true });
  return lines;
}

// ---------------------------------------------------------------- orden de cocina

const isFromAnotherDay = (order: Order, printedAt: string): boolean => businessDate(printedAt) !== order.businessDate;

/** El folio se cuenta por día: el de otro día puede ser también el de un pedido de hoy, así que lleva su fecha en grande. */
const kitchenFolio = (order: Order, printedAt: string): TicketLine[] => [
  bigTitle(`FOLIO ${order.folio}`),
  ...(isFromAnotherDay(order, printedAt) ? [title('PEDIDO DEL'), bigTitle(formatDate(order.createdAt))] : []),
];

/** Un encargo dice siempre cuándo se pidió: aquí, si se imprime ese mismo día; si no, ya va junto al folio. */
const kitchenSchedule = (order: Order, printedAt: string): TicketLine[] =>
  scheduled(order, isFromAnotherDay(order, printedAt) ? [] : [{ text: `Pedido el ${formatDate(order.createdAt)}` }]);

/** Sin precios ni pagos. */
function kitchen(order: Order, marks: readonly TicketLine[], printedAt: string): TicketLine[] {
  return [
    title('ORDEN DE COCINA'),
    ...marks,
    ...kitchenFolio(order, printedAt),
    title(SERVICE[order.serviceType]),
    SEPARATOR,
    ...kitchenSchedule(order, printedAt),
    big(order.customerName),
    ...delivery(order),
    ...(order.note ? [bold(`Nota: ${order.note}`)] : []),
    SEPARATOR,
    ...order.lines.filter((line) => line.kind === 'product').flatMap(kitchenItem),
    SEPARATOR,
  ];
}

/** El folio y la mesa o el cliente en grande; luego «AGREGADO», «QUITADO» y «CAMBIO», solo los que tengan algo. */
function kitchenChange(before: Order, order: Order, printedAt: string): TicketLine[] {
  const { added, removed, info } = kitchenDiff(before, order);
  const section = (name: string, items: readonly TicketLine[]): TicketLine[] => (items.length > 0 ? [bigTitle(name), ...items, SEPARATOR] : []);
  return [
    title('CAMBIO A UNA ORDEN'),
    ...kitchenFolio(order, printedAt),
    title(SERVICE[order.serviceType]),
    SEPARATOR,
    ...kitchenSchedule(order, printedAt),
    big(order.customerName),
    SEPARATOR,
    ...section('AGREGADO', added.flatMap(kitchenItem)),
    ...section('QUITADO', removed.flatMap(kitchenItem)),
    ...section('CAMBIO', info.flatMap((key) => [bold(`${INFO[key].label}: ${INFO[key].of(order)}`), { text: `Antes: ${INFO[key].of(before)}` }])),
  ];
}

const INFO: Readonly<Record<KitchenInfo, { readonly label: string; readonly of: (order: Order) => string }>> = {
  service: { label: 'Entrega', of: (order) => SERVICE[order.serviceType] },
  customer: { label: 'Mesa o cliente', of: (order) => order.customerName },
  zone: { label: 'Zona', of: (order) => zoneOf(order) ?? 'ninguna' },
  address: { label: 'Dirección', of: (order) => order.deliveryAddress ?? 'ninguna' },
  schedule: { label: 'Para', of: ({ scheduledFor }) => (scheduledFor === null ? 'ahora' : `${formatDate(scheduledFor)}, ${formatTime(scheduledFor)}`) },
  note: { label: 'Nota', of: (order) => order.note ?? 'ninguna' },
};

function kitchenItem(line: KitchenItem): TicketLine[] {
  return [
    big(`${line.quantity} x ${upper(line.name)}`),
    ...line.modifiers.filter((m) => m.isSpecialty).map((m) => bold(`- ${m.name}`)),
    ...line.modifiers.filter((m) => !m.isSpecialty).map((m) => bold(`+ ${m.name}`)),
    ...(line.note ? [bold(`* NOTA: ${line.note}`)] : []),
  ];
}

// ---------------------------------------------------------------- lo que llevan los dos

/** La entrega de un encargo, en grande. Nada si no es encargo. */
function scheduled(order: Order, extra: readonly TicketLine[] = []): TicketLine[] {
  if (order.scheduledFor === null) return [];
  return [bold('ENCARGO PARA'), big(formatDate(order.scheduledFor)), big(formatTime(order.scheduledFor)), ...extra, SEPARATOR];
}

function delivery(order: Order): TicketLine[] {
  const zone = order.lines.find((line) => line.kind === 'delivery');
  return [
    ...(zone ? [{ text: `Zona: ${zone.name}` }] : []),
    ...(order.deliveryAddress ? [{ text: `Dirección: ${order.deliveryAddress}` }] : []),
  ];
}
