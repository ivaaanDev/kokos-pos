// El papel del corte, para cerrarlo y para reimprimirlo. Función pura sobre la foto ya recortada: sin `caja.verEsperado` llega
// sin importes y solo salen lo contado, cuántos pedidos faltan por cobrar y las firmas.

import { compareCash, formatDate, formatMXN, formatShortDate, formatTime, type CashCut, type ClosedCutView, type OutflowKind, type PaymentMethod } from '@pos/core';
import type { TicketLine } from '../devices/escpos';

const METHODS: ReadonlyArray<readonly [PaymentMethod, string, string]> = [
  ['cash', 'Efectivo', 'Reembolsos en efectivo'], ['card', 'Tarjeta', 'Reembolsos con tarjeta'], ['transfer', 'Transferencia', 'Reembolsos por transferencia'],
];
const OUTFLOW: Readonly<Record<OutflowKind, string>> = { gasto: 'Gasto', sueldo: 'Sueldo', retiro: 'Retiro' };

const SEPARATOR: TicketLine = { separator: true };
const BLANK: TicketLine = { text: '' };
const title = (text: string): TicketLine => ({ text, center: true, bold: true });
const amount = (left: string, cents: number): TicketLine => ({ left, right: formatMXN(cents) });
const total = (left: string, cents: number): TicketLine => ({ left, right: formatMXN(cents), bold: true });
const moment = (iso: string): string => `${formatDate(iso)}, ${formatTime(iso)}`;
const signature = (who: string): TicketLine[] => [BLANK, BLANK, BLANK, { text: '_'.repeat(32), center: true }, { text: who, center: true }];

export function buildCutReceipt(view: ClosedCutView, { isReprint }: { readonly isReprint: boolean }): TicketLine[] {
  const { cut, countedCents, differenceCents } = view;
  return [
    { text: "KOKO'S PIZZA", center: true, bold: true, double: true },
    title('CORTE DE CAJA'),
    ...(isReprint ? [title('REIMPRESIÓN')] : []),
    SEPARATOR,
    { text: `Abrió ${view.openedByName}: ${moment(view.openedAt)}` },
    { text: `Cerró ${view.closedByName}: ${moment(view.closedAt)}` },
    SEPARATOR,
    ...(cut === null ? [] : [...collected(cut), SEPARATOR, ...drawer(cut)]),
    { left: 'CONTADO', right: formatMXN(countedCents), bold: true, double: true },
    ...(differenceCents === null ? [{ text: 'La diferencia la revisa quien tenga permiso.' }] : [difference(differenceCents)]),
    SEPARATOR,
    ...(cut === null ? [] : movements(cut, view.closedAt)),
    ...owed(view),
    ...signature('Entrega'),
    ...signature('Recibe'),
  ];
}

/** Los reembolsos van por método, y solo si hubo. */
function collected(cut: CashCut): TicketLine[] {
  return [
    { text: 'COBRADO', bold: true },
    ...METHODS.map(([method, name]) => amount(name, cut.collected[method])),
    ...METHODS.filter(([method]) => cut.refunded[method] > 0).map(([method, , name]) => amount(name, -cut.refunded[method])),
    total('Total', cut.netCents),
  ];
}

function drawer(cut: CashCut): TicketLine[] {
  return [
    { text: 'EFECTIVO EN EL CAJÓN', bold: true },
    amount('Fondo inicial', cut.openingCents),
    amount('Cobrado en efectivo', cut.collected.cash),
    amount('Reembolsos en efectivo', cut.refunded.cash === 0 ? 0 : -cut.refunded.cash),
    amount('Entradas', cut.inflowsCents),
    amount('Salidas', cut.outflowsCents === 0 ? 0 : -cut.outflowsCents),
    total('Esperado', cut.expectedCents),
  ];
}

function difference(cents: number): TicketLine {
  const result = compareCash(cents);
  if (result === 'cuadra') return { text: 'CUADRA', bold: true, double: true };
  return { left: result === 'faltan' ? 'FALTAN' : 'SOBRAN', right: formatMXN(Math.abs(cents)), bold: true, double: true };
}

function movements(cut: CashCut, closedAt: string): TicketLine[] {
  if (cut.movements.length === 0) return [];
  return [
    { text: 'ENTRADAS Y SALIDAS', bold: true },
    ...cut.movements.flatMap((m): TicketLine[] => [
      amount(`${m.kind === null ? 'Entrada' : OUTFLOW[m.kind]}: ${m.reason}`, m.type === 'salida' ? -m.amountCents : m.amountCents),
      { text: [formatShortDate(m.createdAt, closedAt), formatTime(m.createdAt), ...(m.operatorName ? [m.operatorName] : [])].join(' · ') },
    ]),
    SEPARATOR,
  ];
}

function owed({ receivables: { count, amountCents, orders }, closedAt }: ClosedCutView): TicketLine[] {
  const pending = `${count} ${count === 1 ? 'pedido' : 'pedidos'}`;
  if (count === 0) return [{ text: 'Por cobrar: nada' }];
  if (orders === null || amountCents === null) return [{ text: `Por cobrar: ${pending}` }];
  return [
    { text: 'POR COBRAR (no es ingreso)', bold: true },
    ...orders.map((o) => amount(`Folio ${o.folio} · ${formatShortDate(o.createdAt, closedAt)} · ${o.customerName}`, o.balanceCents)),
    total(pending, amountCents),
  ];
}
