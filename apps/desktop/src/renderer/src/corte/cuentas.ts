// Las cuentas de la caja como se muestran, y lo que se avisa al abrirla o mover efectivo. Funciones puras: los importes ya los
// calculó main.

import { businessDate, formatMXN, formatShortDate, formatTime, type CashCut, type CashMovementType, type CashMovementView, type OutflowKind } from '@pos/core';
import type { CashSessionSummary, PaperStatus } from '@pos/contracts';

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

/** La caja puede seguir abierta de otro día: entonces lo cobrado no es solo de hoy. */
export const collectedTitle = (openedAt: string, nowIso: string): string =>
  (isToday(openedAt, nowIso) ? 'Cobrado hoy' : `Cobrado desde el ${formatShortDate(openedAt, nowIso)}`);

export function openedText({ openedAt, openedByName }: CashSessionSummary, nowIso: string): string {
  const time = formatTime(openedAt);
  // «a la 1:05», «a las 2:05».
  const at = `a ${time.startsWith('1:') ? 'la' : 'las'} ${time}`;
  return `La abrió ${openedByName || 'alguien'} ${isToday(openedAt, nowIso) ? '' : `el ${formatShortDate(openedAt, nowIso)} `}${at}`;
}

export const receivablesText = (count: number): string =>
  (count === 0 ? 'No hay pedidos con saldo.' : `${count} ${count === 1 ? 'pedido' : 'pedidos'} con saldo. ${count === 1 ? 'No es ingreso: pasa' : 'No son ingreso: pasan'} a la siguiente caja.`);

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

/** Ya quedó registrado. Si el cajón no se pudo abrir, el aviso se queda hasta cerrarlo. */
function withDrawer(done: string, drawer: PaperStatus): Text {
  if (drawer === 'queued' || drawer === 'none') return { kind: 'success', text: done };
  return { kind: 'warning', text: `${done} ${drawer === 'unconfigured' ? 'No hay impresora elegida' : 'La impresora falló'}: abre el cajón con la llave.` };
}

export const openedNotice = (openingCents: number, drawer: PaperStatus): Text => withDrawer(`Caja abierta con ${formatMXN(openingCents)}.`, drawer);

export const movedNotice = (type: CashMovementType, amountCents: number, drawer: PaperStatus): Text =>
  withDrawer(`${type === 'entrada' ? 'Entrada' : 'Salida'} de ${formatMXN(amountCents)} registrada.`, drawer);
