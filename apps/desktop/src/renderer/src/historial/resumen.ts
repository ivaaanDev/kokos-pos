// Ventas como se muestra, en funciones puras: el dinero de un día, en qué grupo va cada pedido y lo que dicen sus pagos y papeles.
// Los importes vienen de main.

import { businessDate, formatMXN, formatShortDate, formatTime, type Order, type Payment, type PaymentMethod } from '@pos/core';
import type { HistoryDay, HistoryEntry, HistoryOrder, OrderPrint, PaymentCash } from '@pos/contracts';
import type { Status } from '@pos/ui';
import { paymentView, type LineView } from '../comandas/textos';
import { signed } from '../corte/cuentas';

// ---------------------------------------------------------------- el día

/** El día anterior o el siguiente. Son fechas sin hora: un día siempre mide lo mismo. */
export const shiftDate = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);

export interface MoneyRow {
  readonly label: string;
  readonly collected: string;
  readonly refunded: string;
  readonly net: string;
}

const METHODS: ReadonlyArray<readonly [PaymentMethod, string]> = [['cash', 'Efectivo'], ['card', 'Tarjeta'], ['transfer', 'Transferencia']];
const METHOD_LABEL = Object.fromEntries(METHODS) as Readonly<Record<PaymentMethod, string>>;

/** Un renglón por método y, al final, el total. */
export function moneyRows({ collected, refunded, netCents }: Pick<HistoryDay, 'collected' | 'refunded' | 'netCents'>): MoneyRow[] {
  const row = (label: string, inCents: number, outCents: number, net: number): MoneyRow =>
    ({ label, collected: signed(inCents), refunded: signed(-outCents), net: signed(net) });
  const sum = (by: HistoryDay['collected']): number => by.cash + by.card + by.transfer;
  return [
    ...METHODS.map(([method, label]) => row(label, collected[method], refunded[method], collected[method] - refunded[method])),
    row('Total', sum(collected), sum(refunded), netCents),
  ];
}

/** El dinero de aquí ya no es el del papel firmado de ese corte. */
export const correctedText = (count: number): string | null =>
  (count === 0 ? null : `${count === 1 ? '1 pago se corrigió' : `${count} pagos se corrigieron`} después de su corte: el papel dice otra cosa.`);

export interface EntryGroup {
  readonly title: string;
  readonly orders: readonly HistoryEntry[];
}

/** Los de otro día van aparte: están aquí porque ese día se cobraron o se devolvieron. */
export const dayGroups = ({ date, orders }: Pick<HistoryDay, 'date' | 'orders'>): EntryGroup[] => [
  { title: 'Pedidos del día', orders: orders.filter((o) => o.businessDate === date) },
  { title: 'De otro día, con pagos de este', orders: orders.filter((o) => o.businessDate !== date) },
].filter((group) => group.orders.length > 0);

// ---------------------------------------------------------------- un pedido

export function entryStatus({ cancelledAt, deliveredAt, balanceCents, paymentStatus }: Pick<HistoryEntry, 'cancelledAt' | 'deliveredAt' | 'balanceCents' | 'paymentStatus'>): Status {
  if (cancelledAt !== null) return 'cancelled';
  return deliveredAt !== null && balanceCents === 0 ? 'delivered' : paymentStatus;
}

/** Lo que falta, si todavía se debe; si no, el total. */
export const entryAmount = ({ cancelledAt, balanceCents, totalCents }: Pick<HistoryEntry, 'cancelledAt' | 'balanceCents' | 'totalCents'>): { readonly amount: string; readonly amountLabel: string } =>
  (cancelledAt === null && balanceCents > 0 ? { amount: formatMXN(balanceCents), amountLabel: 'Resta' } : { amount: formatMXN(totalCents), amountLabel: 'Total' });

/** «hoy, 2:30 p. m.»; si no es de hoy, «vie 18 dic, 2:30 p. m.». */
const moment = (iso: string, nowIso: string): string =>
  (businessDate(iso) === businessDate(nowIso) ? `hoy, ${formatTime(iso)}` : `${formatShortDate(iso, nowIso)}, ${formatTime(iso)}`);

/** Solo al empezar un renglón, y solo «Hoy»: los días van en minúscula en toda la caja. */
const capital = (text: string): string => text.replace(/^hoy/, 'Hoy');

/** Cuándo, quién y en qué caja. Aquí el pago va con su propio signo: no se está restando de un saldo. */
export function historyPayment(order: Order, payment: Payment, { operators, cash, corrections }: Pick<HistoryOrder, 'operators' | 'cash' | 'corrections'>, nowIso: string): LineView {
  const isRefund = payment.kind === 'refund';
  const who = operators[payment.operatorId];
  const session = cash[payment.id];
  return {
    key: payment.id,
    name: paymentView(order, payment, operators).name,
    details: [
      [capital(moment(payment.createdAt, nowIso)), ...(who ? [`${isRefund ? 'Devolvió' : 'Cobró'} ${who}`] : [])].join(' · '),
      ...(session ? [session.closedAt === null ? 'En la caja abierta' : `Corte cerrado: ${moment(session.closedAt, nowIso)}`] : []),
      ...corrections.filter((c) => c.paymentId === payment.id).map((c) =>
        [`Corregido: era ${METHOD_LABEL[c.from]}`, moment(c.createdAt, nowIso), ...(c.operatorName ? [c.operatorName] : []), c.reason].join(' · ')),
      ...(session?.cutMethod && session.cutMethod !== payment.method ? [`El corte ya estaba cerrado: ahí quedó como ${METHOD_LABEL[session.cutMethod]}`] : []),
    ],
    amount: signed(isRefund ? -payment.amountCents : payment.amountCents),
  };
}

/** Qué cambia al corregirlo. `method`: el que se va a poner, o null si aún no se elige. */
export function correctionEffect(payment: Pick<Payment, 'method' | 'amountCents'>, method: PaymentMethod | null, cash: PaymentCash | null, nowIso: string): string {
  const only = 'Solo cambia el registro: no abre el cajón.';
  if (cash === null) return `${only} Es de antes de que hubiera cortes.`;
  if (cash.closedAt !== null) return `${only} Su corte ya está cerrado (${moment(cash.closedAt, nowIso)}) y no cambia: ahí seguirá como ${METHOD_LABEL[cash.cutMethod ?? payment.method]}.`;
  const change = payment.method === 'cash' ? 'menos' : method === 'cash' ? 'más' : null;
  return method === null || change === null ? only : `${only} En el corte de esta caja se esperarán ${formatMXN(payment.amountCents)} ${change} en efectivo.`;
}

const RESULT: Readonly<Record<NonNullable<OrderPrint['result']>, string>> = {
  printed: 'Impreso', unknown: 'No se sabe si salió', failed: 'No salió', cancelled: 'Impresión cancelada',
};

export function printRow({ id, paper, isReprint, isChange, sentAt, result }: OrderPrint, nowIso: string): { readonly key: string; readonly name: string; readonly detail: string } {
  const name = paper === 'ticket' ? 'Ticket' : isChange ? 'Cambio a cocina' : 'Orden de cocina';
  return { key: id, name: isReprint ? `${name}, reimpresión` : name, detail: `${capital(moment(sentAt, nowIso))} · ${result === null ? 'En espera' : RESULT[result]}` };
}

export const cancelledText = ({ cancelledAt, cancelReason }: Pick<Order, 'cancelledAt' | 'cancelReason'>, nowIso: string): string | null =>
  (cancelledAt === null ? null : `Cancelado: ${moment(cancelledAt, nowIso)}${cancelReason ? ` · ${cancelReason}` : ''}`);
