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

/** «sáb 19 dic 2026». */
export function formatDate(iso: string): string {
  const { year, month, day } = localParts(iso);
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday} ${day} ${MONTHS[month - 1]} ${year}`;
}

/** «2:30 p. m.». */
export function formatTime(iso: string): string {
  const { hour, minute } = localParts(iso);
  return `${hour % 12 || 12}:${pad(minute)} ${hour < 12 ? 'a. m.' : 'p. m.'}`;
}
