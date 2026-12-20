// El cobro, como funciones puras: los pagos ya agregados, el que se está capturando y lo que se enseña de ellos.
// Los importes son para mostrar y para avisar antes. A main viaja lo que capturó el cajero y si quiere dejarlo pagado;
// el total, el saldo y el cambio los calcula main (AGENTS, «Reglas de arquitectura»).

import { checkPayment, formatMXN, ORDER_LIMITS, parsePesos, sumCents, type PaymentMethod } from '@pos/core';
import type { ChargeInput, PaymentCaptureInput } from '@pos/contracts';

export type CheckoutPayments = Pick<ChargeInput, 'payments' | 'paysInFull' | 'printTicket'>;

/** El pago que se está capturando. */
export interface Capture {
  /** Nace con el cobro, o al agregar otro pago, y no cambia en los reintentos. */
  readonly id: string;
  readonly method: PaymentMethod;
  /** null: todo lo que falta, aunque el total cambie. */
  readonly amountText: string | null;
  /** null: exacto. */
  readonly receivedText: string | null;
}

export interface Checkout {
  readonly added: readonly PaymentCaptureInput[];
  readonly capture: Capture;
}

export interface CheckoutContext {
  /** Lo que hay que cubrir: el total o, en un pedido guardado, lo que resta. */
  readonly totalCents: number;
  /** Lo que ya se había pagado de un pedido guardado. */
  readonly paidCents?: number;
  /** Con fecha de entrega: solo ahí se revisa el mínimo. */
  readonly isScheduled: boolean;
  readonly minDepositCents: number;
}

const newCapture = (method: PaymentMethod, id: string = crypto.randomUUID()): Capture => ({ id, method, amountText: null, receivedText: null });

export const startCheckout = (id?: string): Checkout => ({ added: [], capture: newCapture('cash', id) });

export type SummaryLabel = PaymentMethod | 'Anticipo' | 'Pagó con' | 'Cambio' | 'Resta' | 'Sobra';
export interface SummaryLine {
  readonly label: SummaryLabel;
  readonly cents: number;
}

export interface CheckoutView {
  /** Lo que falta sin contar el pago que se captura. */
  readonly remainingCents: number;
  /** Lo que dicen los campos: lo escrito o, si nadie ha escrito, el importe que toca. */
  readonly amountField: string;
  readonly receivedField: string;
  readonly amountCents: number | null;
  readonly receivedCents: number | null;
  readonly amountError: string | undefined;
  readonly receivedError: string | undefined;
  /** Los pagos que irían a main. null si falta corregir algo. */
  readonly payments: readonly PaymentCaptureInput[] | null;
  /** Lo que entra ahora, sin el cambio. */
  readonly incomingCents: number;
  readonly paysInFull: boolean;
  readonly isBelowMin: boolean;
  readonly lines: readonly SummaryLine[];
  /** Lo que más importa de la cuenta, en grande. */
  readonly result: SummaryLine;
}

/** El mismo tope del contrato. */
const MAX_CENTS = 99_999_999;
const WITH: Readonly<Record<'card' | 'transfer', string>> = { card: 'Con tarjeta', transfer: 'Con transferencia' };

function amountProblem(method: PaymentMethod, amountCents: number | null, remainingCents: number): string | undefined {
  if (amountCents === null) return 'Escribe un importe, por ejemplo 150 o 150.50.';
  if (amountCents === 0) return 'El pago debe ser mayor que $0.00.';
  if (amountCents <= remainingCents) return undefined;
  const max = formatMXN(remainingCents);
  return method === 'cash' ? `Máximo ${max}. Lo que te dio va en «Pagó con».` : `${WITH[method]}, máximo ${max}. Baja el monto o agrega otro pago.`;
}

function receivedProblem(receivedCents: number | null, amountCents: number): string | undefined {
  if (receivedCents === null) return 'Escribe con cuánto pagó, por ejemplo 500.';
  if (receivedCents > MAX_CENTS) return `El importe máximo es ${formatMXN(MAX_CENTS)}.`;
  return receivedCents < amountCents ? `No alcanza: son ${formatMXN(amountCents)}.` : undefined;
}

export const changeOf = ({ amountCents, receivedCents }: PaymentCaptureInput): number => (receivedCents ?? amountCents) - amountCents;

export function checkoutView({ added, capture }: Checkout, { totalCents, paidCents = 0, isScheduled, minDepositCents }: CheckoutContext): CheckoutView {
  const { id, method } = capture;
  const remainingCents = totalCents - sumCents(added.map((p) => p.amountCents));
  const amountCents = capture.amountText === null ? Math.max(0, remainingCents) : parsePesos(capture.amountText);
  const receivedCents = method !== 'cash' ? null : capture.receivedText === null ? amountCents : parsePesos(capture.receivedText);

  // El total bajó con pagos ya agregados: si ya alcanzan, no falta capturar nada.
  const isCovered = remainingCents === 0 && added.length > 0;
  const amountError = isCovered ? undefined : remainingCents < 0 ? 'Los pagos agregados pasan del total. Quita uno.' : amountProblem(method, amountCents, remainingCents);
  const receivedError = isCovered || method !== 'cash' || amountCents === null || amountError !== undefined ? undefined : receivedProblem(receivedCents, amountCents);
  const current: PaymentCaptureInput | null = amountCents === null ? null : { id, method, amountCents, ...(receivedCents === null ? {} : { receivedCents }) };
  // La misma revisión de main. Los mensajes de arriba solo dicen mejor cómo corregirlo.
  const isValid = current !== null && amountError === undefined && receivedError === undefined && checkPayment(remainingCents, current).ok;

  const payments = isCovered ? added : isValid ? [...added, current] : null;
  const listed = payments ?? added;
  const incomingCents = sumCents(listed.map((p) => p.amountCents));
  const balanceCents = totalCents - incomingCents;
  const hasCash = listed.some((p) => p.method === 'cash');
  const change: SummaryLine = { label: 'Cambio', cents: sumCents(listed.map(changeOf)) };
  const overCents = amountCents === null ? 0 : amountCents - remainingCents;
  const [only] = listed;
  const isSingle = listed.length === 1 && only !== undefined;
  const byMethod = listed.map((p): SummaryLine => ({ label: isSingle && balanceCents > 0 ? 'Anticipo' : p.method, cents: p.amountCents }));

  let lines: SummaryLine[];
  let result: SummaryLine;
  if (!isCovered && amountCents !== null && overCents > 0) {
    lines = [...byMethod, { label: method, cents: amountCents }];
    result = { label: 'Sobra', cents: overCents };
  } else if (balanceCents > 0) {
    lines = [...byMethod, ...(hasCash ? [change] : [])];
    result = { label: 'Resta', cents: balanceCents };
  } else if (hasCash) {
    lines = [...byMethod, isSingle ? { label: 'Pagó con', cents: only.receivedCents ?? only.amountCents } : { label: 'Resta', cents: 0 }];
    result = change;
  } else {
    lines = byMethod;
    result = { label: 'Resta', cents: 0 };
  }

  const field = (text: string | null, cents: number | null): string => text ?? formatMXN(cents ?? 0);
  return {
    remainingCents,
    amountField: field(capture.amountText, amountCents),
    receivedField: field(capture.receivedText, receivedCents),
    amountCents,
    receivedCents,
    amountError,
    receivedError,
    payments,
    incomingCents: payments === null ? 0 : incomingCents,
    paysInFull: payments !== null && balanceCents === 0,
    isBelowMin: isScheduled && payments !== null && paidCents + incomingCents < Math.min(minDepositCents, paidCents + totalCents),
    lines,
    result,
  };
}

// ---------------------------------------------------------------- cambios

export const setCapture = (checkout: Checkout, patch: Partial<Omit<Capture, 'id'>>): Checkout => ({ ...checkout, capture: { ...checkout.capture, ...patch } });

/** Al salir de un campo: «500» se ve «$500.00», y el importe que ya tocaba vuelve a seguir al total. */
export function tidyFields(checkout: Checkout, view: CheckoutView): Checkout {
  const { amountText, receivedText } = checkout.capture;
  const tidy = (text: string | null, cents: number | null, natural: number | null): string | null =>
    text === null || cents === natural ? null : cents === null ? text : formatMXN(cents);
  return setCapture(checkout, {
    amountText: tidy(amountText, view.amountCents, view.remainingCents),
    receivedText: view.amountCents === null ? receivedText : tidy(receivedText, view.receivedCents, view.amountCents),
  });
}

/** Con el monto de este pago ya se cubre todo: no hay nada que dejarle a otro. */
export const needsLowerAmount = (view: CheckoutView): boolean => view.payments === null || view.paysInFull;

export const canAddMore = ({ added }: Checkout): boolean => added.length + 1 < ORDER_LIMITS.payments;

/** El pago capturado pasa a la lista y empieza otro con lo que falta. Si todavía no se puede, queda igual. */
export function addPayment(checkout: Checkout, view: CheckoutView, id?: string): Checkout {
  if (needsLowerAmount(view) || view.payments === null || !canAddMore(checkout)) return checkout;
  return { added: view.payments, capture: newCapture(checkout.capture.method === 'cash' ? 'card' : 'cash', id) };
}

export const removePayment = (checkout: Checkout, id: string): Checkout => ({ ...checkout, added: checkout.added.filter((p) => p.id !== id) });

/**
 * main no aceptó el cobro y quizá cambió el total. Si se quería dejar pagado, este pago vuelve a ser «lo que falta»: así
 * un segundo toque no lo convierte en anticipo.
 */
export const afterRejection = (checkout: Checkout, view: CheckoutView): Checkout => (view.paysInFull ? setCapture(checkout, { amountText: null }) : checkout);

// ---------------------------------------------------------------- montos rápidos

/** Con qué es fácil que pague, además de exacto: para $410.00, $500.00 y $1,000.00. */
export const quickCash = (amountCents: number): number[] =>
  [...new Set([10_000, 50_000, 100_000].map((step) => Math.ceil(amountCents / step) * step))].filter((cents) => cents > amountCents);
