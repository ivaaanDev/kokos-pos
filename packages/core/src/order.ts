// El pedido (ADR-005 y REGLAS-NEGOCIO, «Pedido», «Pagos» y «Estados del pedido»): sus tipos y sus cuentas.
// Funciones puras y en centavos. main las usa para guardar y para el recibo; la ventana, solo para mostrar.

import type { DeliveryMode } from './catalog';
import { assertCents, formatMXN, sumCents, type Cents } from './money';
import type { Permission } from './permissions';
import { normalizeText } from './text';

// ---------------------------------------------------------------- tipos

/** Comer aquí, pasa a recoger y domicilio. */
export const SERVICE_TYPES = ['dine_in', 'pickup', 'delivery'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

/** Efectivo, tarjeta y transferencia. */
export const PAYMENT_METHODS = ['cash', 'card', 'transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_KINDS = ['payment', 'refund'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

/** Nombre de un pedido sin cliente ni mesa. */
export const DEFAULT_CUSTOMER = 'Mostrador';

/** Topes de un pedido. Los revisa el contrato; la ventana los usa para no dejar pasarse. */
export const ORDER_LIMITS = {
  quantity: 99,
  items: 60,
  modifiers: 30,
  customerName: 60,
  deliveryAddress: 200,
  note: 200,
  itemNote: 120,
  payments: 10,
  cancelReason: 120,
} as const;

/** Anticipo mínimo de un encargo mientras el admin no ponga otro: $100. */
export const MIN_DEPOSIT_CENTS = 10_000;

/** Un modificador congelado. `priceCents` es lo que se cobró por él en una pieza: 0 en una especialidad gratis. */
export interface OrderModifier {
  readonly modifierId: string;
  readonly name: string;
  readonly isSpecialty: boolean;
  readonly priceCents: Cents;
}

export interface ProductLine {
  readonly kind: 'product';
  readonly id: string;
  readonly productId: string;
  readonly name: string;
  readonly quantity: number;
  /** Precio base de una pieza, sin modificadores. */
  readonly unitPriceCents: Cents;
  readonly chargesDelivery: boolean;
  readonly freeSpecialties: number;
  readonly extraSpecialtyPriceCents: Cents;
  readonly modifiers: readonly OrderModifier[];
  readonly amountCents: Cents;
  readonly note: string | null;
}

/** El envío es un renglón propio. `quantity` son los envíos cobrados; puede ser 0 en una zona por artículo. */
export interface DeliveryLine {
  readonly kind: 'delivery';
  readonly id: string;
  readonly zoneId: string;
  /** Nombre de la zona. */
  readonly name: string;
  readonly chargeMode: DeliveryMode;
  readonly quantity: number;
  readonly unitPriceCents: Cents;
  readonly amountCents: Cents;
}

export type OrderLine = ProductLine | DeliveryLine;

/** Un pago o un reembolso. `amountCents` siempre es positivo; `kind` dice si suma o resta. */
export interface Payment {
  readonly id: string;
  readonly kind: PaymentKind;
  readonly method: PaymentMethod;
  readonly amountCents: Cents;
  /** Con cuánto pagó, solo en efectivo. */
  readonly receivedCents: Cents | null;
  /** Solo en un reembolso: el pago que devuelve. */
  readonly refundOf?: string;
  readonly createdAt: string;
  readonly operatorId: string;
}

export interface Order {
  readonly id: string;
  readonly branchId: string;
  readonly deviceId: string;
  /** Día en que se tomó, en la hora de la pizzería. El folio se cuenta por caja y por este día. */
  readonly businessDate: string;
  readonly folio: number;
  readonly serviceType: ServiceType;
  /** El cliente o, en comer aquí, «Mesa o nombre». */
  readonly customerName: string;
  readonly deliveryAddress: string | null;
  readonly note: string | null;
  /** Fecha y hora de entrega. Con ella, el pedido es un encargo. */
  readonly scheduledFor: string | null;
  readonly deliveredAt: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
  readonly operatorId: string;
  readonly createdAt: string;
  /** Sube con cada cambio que cocina debe conocer (ADR-015). Sin él, 0. */
  readonly kitchenRevision?: number;
  readonly lines: readonly OrderLine[];
  readonly payments: readonly Payment[];
}

/** ¿Es el que se busca? Por nombre o por número. El folio se repite cada día: lo cumplen todos los que lo tengan. */
export function matchesOrder(order: Pick<Order, 'folio' | 'customerName'>, search: string): boolean {
  const key = normalizeText(search);
  const folio = /^(?:pedido )?(\d+)$/.exec(key)?.[1];
  return normalizeText(order.customerName).includes(key) || (folio !== undefined && Number(folio) === order.folio);
}

// ---------------------------------------------------------------- precios

const assertCount = (value: number, min: number, label: string): void => {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`La ${label} debe ser un entero de ${min} o más.`);
};

const assertPrice = (value: number, label: string): void => {
  assertCents(value, label);
  if (value < 0) throw new RangeError(`El ${label} no puede ser negativo.`);
};

export interface PricedItem<M> {
  /** Los mismos modificadores, en el mismo orden, con el precio que se congela. */
  readonly modifiers: ReadonlyArray<M & { readonly priceCents: Cents }>;
  /** Una pieza con sus modificadores. */
  readonly pieceCents: Cents;
  readonly amountCents: Cents;
}

/**
 * Regla de especialidades: las primeras N van gratis y cada una de más cuesta el precio extra DEL PRODUCTO, no el del
 * modificador. Los demás modificadores cobran su propio precio. El orden no cambia el importe.
 */
export function priceItem<M extends { readonly isSpecialty: boolean; readonly priceCents: Cents }>(
  product: { readonly priceCents: Cents; readonly freeSpecialties: number; readonly extraSpecialtyPriceCents: Cents },
  modifiers: readonly M[],
  quantity: number,
): PricedItem<M> {
  assertCount(quantity, 1, 'cantidad');
  assertCount(product.freeSpecialties, 0, 'cantidad de especialidades gratis');
  assertPrice(product.priceCents, 'precio');
  assertPrice(product.extraSpecialtyPriceCents, 'precio de especialidad extra');
  let specialties = 0;
  const priced = modifiers.map((modifier) => {
    if (!modifier.isSpecialty) {
      assertPrice(modifier.priceCents, 'precio del extra');
      return modifier;
    }
    specialties += 1;
    return { ...modifier, priceCents: specialties > product.freeSpecialties ? product.extraSpecialtyPriceCents : 0 };
  });
  const pieceCents = product.priceCents + sumCents(priced.map((m) => m.priceCents));
  const amountCents = pieceCents * quantity;
  assertCents(amountCents);
  return { modifiers: priced, pieceCents, amountCents };
}

/**
 * Por viaje: el costo, una vez por pedido. Por artículo: el costo por cada PIEZA que cobra envío, estén en uno o en
 * varios renglones (igual que la v2).
 */
export function deliveryCharge(
  zone: { readonly costCents: Cents; readonly chargeMode: DeliveryMode },
  items: ReadonlyArray<{ readonly quantity: number; readonly chargesDelivery: boolean }>,
): { readonly quantity: number; readonly amountCents: Cents } {
  assertPrice(zone.costCents, 'costo de envío');
  const quantity = zone.chargeMode === 'per_trip'
    ? 1
    : items.reduce((pieces, item) => pieces + (item.chargesDelivery ? item.quantity : 0), 0);
  const amountCents = zone.costCents * quantity;
  assertCents(amountCents);
  return { quantity, amountCents };
}

/** Suma de renglones, con el del envío. */
export const orderTotal = (lines: ReadonlyArray<{ readonly amountCents: Cents }>): Cents =>
  sumCents(lines.map((line) => line.amountCents));

// ---------------------------------------------------------------- pagos

type Movement = Pick<Payment, 'kind' | 'amountCents'>;

/** Lo pagado (pagos menos reembolsos) y lo que falta. */
export function orderBalance(totalCents: Cents, payments: readonly Movement[]): { readonly paidCents: Cents; readonly balanceCents: Cents } {
  const paidCents = sumCents(payments.map((p) => (p.kind === 'refund' ? -p.amountCents : p.amountCents)));
  return { paidCents, balanceCents: totalCents - paidCents };
}

export type PaymentCheck =
  | { readonly ok: true; readonly changeCents: Cents }
  | { readonly ok: false; readonly message: string };

/** ¿Se puede registrar este pago con ese saldo? Solo el efectivo da cambio: `receivedCents` es con cuánto pagó. */
export function checkPayment(
  balanceCents: Cents,
  payment: { readonly method: PaymentMethod; readonly amountCents: Cents; readonly receivedCents?: Cents | null | undefined },
): PaymentCheck {
  const fail = (message: string): PaymentCheck => ({ ok: false, message });
  const { method, amountCents } = payment;
  const received = payment.receivedCents ?? null;
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return fail('El pago debe ser mayor que $0.00.');
  if (balanceCents <= 0) return fail('El pedido ya está pagado.');
  if (amountCents > balanceCents) return fail(`El pago no puede pasar de lo que resta: ${formatMXN(balanceCents)}.`);
  if (received === null) return { ok: true, changeCents: 0 };
  if (method !== 'cash') return fail('Solo el efectivo da cambio.');
  if (!Number.isSafeInteger(received) || received < amountCents) return fail('Lo recibido no alcanza para el pago.');
  return { ok: true, changeCents: received - amountCents };
}

/** «Por cobrar», «Con anticipo» y «Pagado». Un pedido de $0.00 no tiene nada por cobrar. */
export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

export function paymentStatus(totalCents: Cents, payments: readonly Movement[]): PaymentStatus {
  const { paidCents, balanceCents } = orderBalance(totalCents, payments);
  if (balanceCents <= 0) return 'paid';
  return paidCents > 0 ? 'partial' : 'unpaid';
}

/** Solo en encargos: ¿lo pagado no llega al mínimo, o al total si es menor? Avisa; no impide guardar. */
export const isBelowMinDeposit = (
  order: { readonly scheduledFor: string | null; readonly totalCents: Cents; readonly paidCents: Cents },
  minCents: Cents,
): boolean => order.scheduledFor !== null && order.paidCents < Math.min(minCents, order.totalCents);

// ---------------------------------------------------------------- reembolsos

export interface Refundable<P> {
  readonly payment: P;
  /** Lo que queda por devolver: el pago menos lo que ya se devolvió de él. */
  readonly cents: Cents;
}

/** Los pagos con algo por devolver, en el orden en que se cobraron. */
export function refundable<P extends Pick<Payment, 'id' | 'kind' | 'amountCents' | 'refundOf'>>(payments: readonly P[]): Array<Refundable<P>> {
  return payments.filter((p) => p.kind === 'payment').flatMap((payment) => {
    const cents = payment.amountCents - sumCents(payments.filter((p) => p.kind === 'refund' && p.refundOf === payment.id).map((p) => p.amountCents));
    return cents > 0 ? [{ payment, cents }] : [];
  });
}

/** ¿Se puede corregir su método? No si algo de él ya se devolvió: ese reembolso salió por el método del pago, o en efectivo. */
export const isCorrectable = (payment: Pick<Payment, 'id' | 'kind'>, payments: ReadonlyArray<Pick<Payment, 'id' | 'refundOf'>>): boolean =>
  payment.kind === 'payment' && !payments.some((p) => p.refundOf === payment.id);

/** De qué pagos sale un reembolso parcial: del último hacia atrás. Los pagos van en el orden en que se cobraron. */
export function splitRefund<P extends Pick<Payment, 'id' | 'kind' | 'amountCents' | 'refundOf'>>(payments: readonly P[], cents: Cents): Array<Refundable<P>> {
  let left = cents;
  return refundable(payments).reverse().flatMap(({ payment, cents: available }) => {
    const part = Math.min(available, left);
    left -= part;
    return part > 0 ? [{ payment, cents: part }] : [];
  });
}

/** Cancelar un pedido ya pagado por completo pide más que cancelar uno abierto. Uno de $0.00 no tiene nada pagado. */
export function cancelPermission(totalCents: Cents, payments: readonly Movement[]): Permission {
  const { paidCents, balanceCents } = orderBalance(totalCents, payments);
  return paidCents > 0 && balanceCents <= 0 ? 'venta.cancelar' : 'comanda.cancelar';
}

// ---------------------------------------------------------------- estado

export type OrderStatus = 'open' | 'closed' | 'cancelled';

/** Abierto mientras el saldo no sea 0, o si es un encargo que aún no se entrega. */
export function orderStatus(order: Pick<Order, 'lines' | 'scheduledFor' | 'deliveredAt' | 'cancelledAt'> & { readonly payments: readonly Movement[] }): OrderStatus {
  if (order.cancelledAt !== null) return 'cancelled';
  if (orderBalance(orderTotal(order.lines), order.payments).balanceCents !== 0) return 'open';
  return order.scheduledFor !== null && order.deliveredAt === null ? 'open' : 'closed';
}
