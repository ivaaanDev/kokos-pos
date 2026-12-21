// Cuentas de la caja abierta. Funciones puras, todo en centavos enteros: las llama main y la ventana solo las muestra.
// De Mostrador (cash.ts), con las reglas de Koko's (REGLAS-NEGOCIO, «Caja y corte»):
//   - efectivo esperado = fondo inicial + cobrado en efectivo − reembolsos en efectivo + entradas − salidas;
//   - tarjeta y transferencia cuentan en lo cobrado, nunca en el cajón;
//   - un reembolso resta en la caja donde se registra, aunque el pago sea de otra;
//   - lo que falta por cobrar va aparte y no se suma a nada;
//   - al cerrar se guarda una foto completa, que ya no se recalcula.

import { formatMXN, sumCents, type Cents } from './money';
import type { PaymentKind, PaymentMethod } from './order';

export const CASH_MOVEMENT_TYPES = ['entrada', 'salida'] as const;
export type CashMovementType = (typeof CASH_MOVEMENT_TYPES)[number];

/** Para qué sale el efectivo. «Retiro» es el dinero que se lleva el dueño: no es un gasto. */
export const OUTFLOW_KINDS = ['gasto', 'sueldo', 'retiro'] as const;
export type OutflowKind = (typeof OUTFLOW_KINDS)[number];

/** Motivo de una entrada o salida: obligatorio. */
export const CASH_REASON_MAX = 120;

export interface CashMovementView {
  readonly id: string;
  readonly type: CashMovementType;
  /** Solo en salidas. */
  readonly kind: OutflowKind | null;
  readonly amountCents: Cents;
  readonly reason: string;
  readonly operatorName: string;
  /** ISO en UTC. */
  readonly createdAt: string;
}

export type ByMethod = Readonly<Record<PaymentMethod, Cents>>;

/** Las cuentas de una caja. */
export interface CashCut {
  readonly openingCents: Cents;
  /** Todo lo que entró por pagos, también de pedidos que después se cancelaron. */
  readonly collected: ByMethod;
  /** Lo que se devolvió en esta caja, sin signo. */
  readonly refunded: ByMethod;
  /** Cobrado menos reembolsos, de todos los métodos. */
  readonly netCents: Cents;
  readonly inflowsCents: Cents;
  readonly outflowsCents: Cents;
  /** El efectivo que debe haber en el cajón. */
  readonly expectedCents: Cents;
  /** Del más viejo al más nuevo. */
  readonly movements: readonly CashMovementView[];
}

export interface BuildCashCutInput {
  readonly openingCents: Cents;
  readonly movements: readonly CashMovementView[];
  /** Pagos y reembolsos registrados en esta caja, uno por uno o ya sumados por tipo y método. */
  readonly payments: ReadonlyArray<{ readonly kind: PaymentKind; readonly method: PaymentMethod; readonly amountCents: Cents }>;
}

/** Lo cobrado y lo devuelto por método. La misma cuenta en el corte y en las ventas de un día. */
export function paymentTotals(payments: BuildCashCutInput['payments']): Pick<CashCut, 'collected' | 'refunded' | 'netCents'> {
  const collected = { cash: 0, card: 0, transfer: 0 };
  const refunded = { cash: 0, card: 0, transfer: 0 };
  for (const { kind, method, amountCents } of payments) (kind === 'refund' ? refunded : collected)[method] += amountCents;
  const total = (by: ByMethod): Cents => by.cash + by.card + by.transfer;
  return { collected, refunded, netCents: total(collected) - total(refunded) };
}

export function buildCashCut({ openingCents, movements, payments }: BuildCashCutInput): CashCut {
  const { collected, refunded, netCents } = paymentTotals(payments);

  let inflowsCents = 0;
  let outflowsCents = 0;
  for (const { type, amountCents } of movements) {
    if (type === 'entrada') inflowsCents += amountCents;
    else outflowsCents += amountCents;
  }

  return {
    openingCents,
    collected,
    refunded,
    netCents,
    inflowsCents,
    outflowsCents,
    expectedCents: openingCents + collected.cash - refunded.cash + inflowsCents - outflowsCents,
    movements,
  };
}

/** Las cuentas como las ve alguien. Sin `caja.verEsperado`, `cut` y el importe por cobrar llegan en null. */
export interface CashCutView {
  readonly cut: CashCut | null;
  /** Pedidos con saldo. No son ingreso: pasan a la siguiente caja. */
  readonly receivables: { readonly count: number; readonly amountCents: Cents | null };
}

/** Corte ciego: quita todo lo que deja deducir lo esperado. Se aplica en main, antes de responder o imprimir. */
export function redactCashCut(view: CashCutView, canSeeExpected: boolean): CashCutView {
  return canSeeExpected ? view : { cut: null, receivables: { count: view.receivables.count, amountCents: null } };
}

/**
 * ¿Se puede sacar este efectivo del cajón, por una salida o un reembolso? Devuelve el mensaje de error, o null si se puede.
 * Cuánto hay solo lo dice a quien puede ver lo esperado.
 */
export function withdrawalCheck(expectedCents: Cents, amountCents: Cents, canSeeExpected: boolean): string | null {
  if (amountCents <= expectedCents) return null;
  const known = canSeeExpected ? `: debe haber ${formatMXN(expectedCents)}` : '';
  return `No hay tanto efectivo registrado en la caja${known}. Si alguien puso dinero, registra primero una entrada.`;
}

// ---------------------------------------------------------------- cierre

/** Contado menos esperado: negativo si falta, positivo si sobra. */
export const cashDifference = (countedCents: Cents, expectedCents: Cents): Cents => countedCents - expectedCents;

export type CashComparison = 'faltan' | 'sobran' | 'cuadra';

export const compareCash = (differenceCents: Cents): CashComparison => (differenceCents < 0 ? 'faltan' : differenceCents > 0 ? 'sobran' : 'cuadra');

/** Un pedido con saldo al cerrar. Los datos son los de ese momento. */
export interface Receivable {
  readonly folio: number;
  /** ISO en UTC: el folio se repite cada día. */
  readonly createdAt: string;
  readonly customerName: string;
  readonly balanceCents: Cents;
}

/** La foto del corte. Se guarda siempre completa; el papel y «Cortes anteriores» la leen y nada la cambia. */
export interface CashSnapshot {
  readonly openedAt: string;
  readonly openedByName: string;
  readonly closedAt: string;
  readonly closedByName: string;
  readonly cut: CashCut;
  readonly countedCents: Cents;
  readonly differenceCents: Cents;
  readonly receivables: readonly Receivable[];
}

/** Un corte cerrado como lo ve alguien. Sin `caja.verEsperado` solo queda lo contado y cuántos pedidos faltan por cobrar. */
export interface ClosedCutView {
  readonly openedAt: string;
  readonly openedByName: string;
  readonly closedAt: string;
  readonly closedByName: string;
  readonly cut: CashCut | null;
  readonly countedCents: Cents;
  readonly differenceCents: Cents | null;
  readonly receivables: { readonly count: number; readonly amountCents: Cents | null; readonly orders: readonly Receivable[] | null };
}

/** Como `redactCashCut`, para la foto: se aplica en main antes de responder o imprimir. */
export function redactSnapshot(snapshot: CashSnapshot, canSeeExpected: boolean): ClosedCutView {
  const { cut, differenceCents, receivables, ...rest } = snapshot;
  const count = receivables.length;
  return canSeeExpected
    ? { ...rest, cut, differenceCents, receivables: { count, amountCents: sumCents(receivables.map((r) => r.balanceCents)), orders: receivables } }
    : { ...rest, cut: null, differenceCents: null, receivables: { count, amountCents: null, orders: null } };
}
