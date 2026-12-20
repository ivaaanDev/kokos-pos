// Las cuentas de la caja como se muestran, y lo que se avisa al abrirla, mover efectivo o cerrar el corte. Funciones puras: los importes ya los
// calculó main.

import {
  businessDate, compareCash, formatDate, formatMXN, formatShortDate, formatTime, type CashCut, type CashMovementType, type CashMovementView, type OutflowKind,
} from '@pos/core';
import type { CashSessionSummary, ClosedCash, ClosedCashSummary, PaperStatus } from '@pos/contracts';

export interface Row {
  readonly label: string;
  readonly amount: string;
}

/** Con el signo menos de verdad, como en Comandas. */
export const signed = (cents: number): string => (cents < 0 ? `−${formatMXN(-cents)}` : formatMXN(Math.abs(cents)));

export const collectedRows = ({ collected, refunded }: CashCut): Row[] => [
  { label: 'Efectivo', amount: signed(collected.cash) },
  { label: 'Tarjeta', amount: signed(collected.card) },
  { label: 'Transferencia', amount: signed(collected.transfer) },
  { label: 'Reembolsos', amount: signed(-(refunded.cash + refunded.card + refunded.transfer)) },
];

export const drawerRows = ({ openingCents, collected, refunded, inflowsCents, outflowsCents }: CashCut): Row[] => [
  { label: 'Fondo inicial', amount: signed(openingCents) },
  { label: 'Cobrado en efectivo', amount: signed(collected.cash) },
  { label: 'Reembolsos en efectivo', amount: signed(-refunded.cash) },
  { label: 'Entradas', amount: signed(inflowsCents) },
  { label: 'Salidas', amount: signed(-outflowsCents) },
];

const isToday = (iso: string, nowIso: string): boolean => businessDate(iso) === businessDate(nowIso);

/** «a la 1:05 p. m.», «a las 2:05 p. m.», y el día si no es el de `sameDay`. */
function moment(iso: string, sameDay: string): string {
  const time = formatTime(iso);
  return `${isToday(iso, sameDay) ? '' : `el ${formatShortDate(iso, sameDay)} `}a ${time.startsWith('1:') ? 'la' : 'las'} ${time}`;
}

/** La caja puede seguir abierta de otro día: entonces lo cobrado no es solo de hoy. */
export const collectedTitle = (openedAt: string, nowIso: string): string =>
  (isToday(openedAt, nowIso) ? 'Cobrado hoy' : `Cobrado desde el ${formatShortDate(openedAt, nowIso)}`);

export const openedText = ({ openedAt, openedByName }: Pick<CashSessionSummary, 'openedAt' | 'openedByName'>, nowIso: string): string =>
  `La abrió ${openedByName || 'alguien'} ${moment(openedAt, nowIso)}`;

export const receivablesText = (count: number): string =>
  (count === 0 ? 'No hay pedidos con saldo.' : `${count} ${count === 1 ? 'pedido' : 'pedidos'} con saldo. ${count === 1 ? 'No es ingreso: pasa' : 'No son ingreso: pasan'} a la siguiente caja.`);

// ---------------------------------------------------------------- cierre

export function differenceText(differenceCents: number): string {
  const result = compareCash(differenceCents);
  return result === 'cuadra' ? 'Cuadra' : `${result === 'faltan' ? 'Faltan' : 'Sobran'} ${formatMXN(Math.abs(differenceCents))}`;
}

/** Un renglón de «Cortes anteriores»: se nombra por el día en que se abrió. */
export const closedRow = ({ openedAt, closedAt, closedByName, countedCents, differenceCents }: ClosedCashSummary): { readonly name: string; readonly detail: string; readonly value: string } => ({
  name: formatDate(openedAt),
  detail: `Cerró ${closedByName || 'alguien'} ${moment(closedAt, openedAt)} · Contado ${formatMXN(countedCents)}`,
  value: differenceText(differenceCents),
});

// ---------------------------------------------------------------- entradas y salidas

export const OUTFLOW_LABEL: Readonly<Record<OutflowKind, string>> = { gasto: 'Gasto', sueldo: 'Sueldo', retiro: 'Retiro' };

export interface MovementRow {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
  readonly amount: string;
}

/** Del más nuevo al más viejo: el que se acaba de registrar se ve sin buscar. */
export const movementRows = (movements: readonly CashMovementView[], nowIso: string): MovementRow[] => movements.map((m) => ({
  id: m.id,
  name: m.reason,
  detail: [
    m.kind === null ? 'Entrada' : OUTFLOW_LABEL[m.kind], ...(isToday(m.createdAt, nowIso) ? [] : [formatShortDate(m.createdAt, nowIso)]), formatTime(m.createdAt),
    ...(m.operatorName ? [m.operatorName] : []),
  ].join(' · '),
  amount: signed(m.type === 'salida' ? -m.amountCents : m.amountCents),
})).reverse();

// ---------------------------------------------------------------- avisos

interface Text { readonly kind: 'success' | 'warning'; readonly text: string }

const withKey = (drawer: PaperStatus): string => `${drawer === 'unconfigured' ? 'No hay impresora elegida' : 'La impresora falló'}: abre el cajón con la llave.`;

/** Ya quedó registrado. Si el cajón no se pudo abrir, el aviso se queda hasta cerrarlo. */
function withDrawer(done: string, drawer: PaperStatus): Text {
  if (drawer === 'queued' || drawer === 'none') return { kind: 'success', text: done };
  return { kind: 'warning', text: `${done} ${withKey(drawer)}` };
}

export const openedNotice = (openingCents: number, drawer: PaperStatus): Text => withDrawer(`Caja abierta con ${formatMXN(openingCents)}.`, drawer);

export const movedNotice = (type: CashMovementType, amountCents: number, drawer: PaperStatus): Text =>
  withDrawer(`${type === 'entrada' ? 'Entrada' : 'Salida'} de ${formatMXN(amountCents)} registrada.`, drawer);

/** Al empezar a contar solo se avisa si el cajón no se pudo abrir. */
export const countNotice = (drawer: PaperStatus): Text | null => (drawer === 'queued' || drawer === 'none' ? null : { kind: 'warning', text: withKey(drawer) });

/** Una diferencia se queda a la vista hasta cerrarla: al cerrar el corte, sus cuentas ya no están en la pantalla. */
export function closedNotice({ countedCents, differenceCents, papers }: ClosedCash): Text {
  const done = differenceCents === null ? `Corte cerrado con ${formatMXN(countedCents)} contados.` : `Corte cerrado. ${differenceText(differenceCents)}.`;
  if (papers === 'unconfigured' || papers === 'failed') {
    return { kind: 'warning', text: `${done} El papel no salió: se puede reimprimir en «Cortes anteriores».` };
  }
  return { kind: differenceCents ? 'warning' : 'success', text: done };
}
