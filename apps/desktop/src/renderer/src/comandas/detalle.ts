// El detalle de un pedido guardado y lo que se avisa de él, como funciones puras. Los nombres y precios son los congelados.

import { formatDate, formatMXN, orderTotal, sumCents, type Order, type OrderLine, type Payment, type PaymentMethod } from '@pos/core';
import type { CancelledOrder, CollectedOrder, PaperStatus } from '@pos/contracts';
import { extra } from '../venta/draft';
import { orderName } from './lista';

export interface LineView {
  readonly key: string;
  readonly quantity?: number;
  readonly name: string;
  readonly details: readonly string[];
  readonly amount: string;
}

const WITH: Readonly<Record<PaymentMethod, string>> = { cash: 'en efectivo', card: 'con tarjeta', transfer: 'con transferencia' };

export function lineView(line: OrderLine): LineView {
  const amount = formatMXN(line.amountCents);
  if (line.kind === 'delivery') return { key: line.id, name: `Envío a ${line.name}`, details: [], amount };
  const label = (m: { readonly name: string; readonly priceCents: number }): string => (m.priceCents === 0 ? m.name : `${m.name} ${extra(m.priceCents)}`);
  const specialties = line.modifiers.filter((m) => m.isSpecialty).map(label).join(', ');
  return {
    key: line.id, quantity: line.quantity, name: line.name, amount,
    details: [...(specialties ? [specialties] : []), ...line.modifiers.filter((m) => !m.isSpecialty).map(label), ...(line.note ? [`Nota: ${line.note}`] : [])],
  };
}

/** Un anticipo es un cobro que no alcanzó a cubrir el total. Los pagos de un mismo cobro llevan la misma hora. */
function isDeposit(order: Order, payment: Payment): boolean {
  const until = order.payments.filter((p) => p.createdAt <= payment.createdAt);
  return sumCents(until.map((p) => (p.kind === 'refund' ? -p.amountCents : p.amountCents))) < orderTotal(order.lines);
}

export function paymentView(order: Order, payment: Payment, operators: Readonly<Record<string, string>>): LineView {
  const isRefund = payment.kind === 'refund';
  const who = operators[payment.operatorId];
  return {
    key: payment.id,
    name: `${isRefund ? 'Reembolso' : isDeposit(order, payment) ? 'Anticipo' : 'Pago'} ${WITH[payment.method]}`,
    details: [[formatDate(payment.createdAt), ...(who ? [`${isRefund ? 'Devolvió' : 'Cobró'} ${who}`] : [])].join(' · ')],
    amount: isRefund ? formatMXN(payment.amountCents) : `−${formatMXN(payment.amountCents)}`,
  };
}

// ---------------------------------------------------------------- avisos

type Named = Parameters<typeof orderName>[0];
interface Text { readonly kind: 'success' | 'warning'; readonly text: string }

const capital = (text: string): string => text.charAt(0).toLocaleUpperCase('es-MX') + text.slice(1);
const join = (done: string, missing: readonly string[]): Text => ({ kind: missing.length > 0 ? 'warning' : 'success', text: [done, ...missing].join(' ') });
const paperProblem = (papers: PaperStatus): string | null =>
  (papers === 'unconfigured' ? 'No hay impresora elegida' : papers === 'failed' ? 'No se pudo imprimir' : null);

export function collectedNotice(order: Named, collected: CollectedOrder, incomingCents: number): Text {
  const name = capital(orderName(order));
  const done = collected.balanceCents > 0
    ? `${name}: se cobraron ${formatMXN(incomingCents)}. Resta ${formatMXN(collected.balanceCents)}.`
    : collected.isDelivered ? `${name}: cobrado y entregado.` : `${name}: cobrado.`;
  const problem = paperProblem(collected.papers);
  return join(done, problem === null ? [] : [`${problem}: no salió el ticket${collected.changeCents === null ? '' : ' ni se abrió el cajón'}.`]);
}

/** Con efectivo por sacar, el aviso se queda hasta cerrarlo. */
export function cancelledNotice(order: Named, cancelled: CancelledOrder): Text {
  const problem = paperProblem(cancelled.papers);
  const isCash = cancelled.cashCents > 0;
  return join(`${capital(orderName(order))}: cancelado.`, [
    ...(isCash ? [`Saca ${formatMXN(cancelled.cashCents)} del cajón.`] : []),
    ...(problem === null ? [] : [`${problem}: avisa a cocina${isCash ? ' y abre el cajón con la llave' : ''}.`]),
  ]);
}
