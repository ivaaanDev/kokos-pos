// Fechas del negocio: se guardan en ISO UTC y se leen en la hora de la pizzería (REGLAS-NEGOCIO, «Decidido»).
// Los formatos son los de DISENO («sáb 19 dic 2026», «2:30 p. m.») y se arman a mano: `toLocaleString('es-MX')`
// da «sáb, 19 de dic de 2026» y sus espacios cambian con la versión de ICU.

export const TIME_ZONE = 'America/Mexico_City';

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'] as const;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
});

interface LocalParts { readonly year: number; readonly month: number; readonly day: number; readonly hour: number; readonly minute: number }

/** Lanza RangeError si la fecha no es válida. */
function localParts(iso: string): LocalParts {
  const parts = new Map(formatter.formatToParts(new Date(iso)).map((p) => [p.type, Number(p.value)]));
  const get = (type: Intl.DateTimeFormatPartTypes): number => parts.get(type) ?? 0;
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') };
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** El día de negocio de una hora UTC: «2026-12-19». */
export function businessDate(iso: string): string {
  const { year, month, day } = localParts(iso);
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** La hora de la pizzería en una hora UTC, como la pide un campo de hora: «14:30». */
export function businessTime(iso: string): string {
  const { hour, minute } = localParts(iso);
  return `${pad(hour)}:${pad(minute)}`;
}

/**
 * Al revés: un día («2026-12-19») y una hora («14:30») de la pizzería, en ISO UTC. Usa siempre TIME_ZONE, así que el
 * reloj de la PC puede estar en otra zona. null si no es una fecha y hora que existan.
 */
export function businessToIso(date: string, time: string): string | null {
  const wanted = Date.parse(`${date}T${time}:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || Number.isNaN(wanted)) return null;
  const { year, month, day, hour, minute } = localParts(new Date(wanted).toISOString());
  const offset = Date.UTC(year, month - 1, day, hour, minute) - wanted;
  const iso = new Date(wanted - offset).toISOString();
  return businessDate(iso) === date && businessTime(iso) === time ? iso : null;
}

/** De cuándo a cuándo va un día de la pizzería, en ISO UTC: desde `from` y antes de `to`. null si no es un día que exista. */
export function dayRange(date: string): { readonly from: string; readonly to: string } | null {
  const from = businessToIso(date, '00:00');
  if (from === null) return null;
  const next = new Date(Date.parse(`${date}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
  const to = businessToIso(next, '00:00');
  return to === null ? null : { from, to };
}

/** «sáb 19 dic 2026». */
export function formatDate(iso: string): string {
  const { year, month, day } = localParts(iso);
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday} ${day} ${MONTHS[month - 1]} ${year}`;
}

/** «sáb 19 dic», para listas. El año solo se dice si no es el de `nowIso`. */
export function formatShortDate(iso: string, nowIso: string): string {
  const full = formatDate(iso);
  return localParts(iso).year === localParts(nowIso).year ? full.slice(0, full.lastIndexOf(' ')) : full;
}

/** «2:30 p. m.». */
export function formatTime(iso: string): string {
  const { hour, minute } = localParts(iso);
  return `${hour % 12 || 12}:${pad(minute)} ${hour < 12 ? 'a. m.' : 'p. m.'}`;
}
