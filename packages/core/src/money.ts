// Dinero en centavos (enteros) de punta a punta. Solo se formatea al mostrar. De Mostrador (money.ts).
// Cambia contra Mostrador: en México la coma es de miles, así que «45,50» no es $45.50 y se rechaza.

export type Cents = number;

export function assertCents(value: number, label = 'importe'): asserts value is Cents {
  if (!Number.isSafeInteger(value)) throw new RangeError(`El ${label} debe ser un entero en centavos.`);
}

const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export const formatMXN = (cents: Cents): string => mxn.format(cents / 100);

/** Sin comas: «45», «45.5», «.5». Con comas, solo de miles bien puestas: «1,200», «1,200.00». */
const PLAIN = /^\d*\.?\d{0,2}$/u;
const GROUPED = /^\d{1,3}(,\d{3})+(\.\d{0,2})?$/u;

/**
 * Texto escrito por una persona → centavos, o null si no es válido.
 * Acepta «45», «45.5», «$1,200.00» y «1200». No acepta negativos, más de 2 decimales ni la coma como punto decimal.
 */
export function parsePesos(text: string): Cents | null {
  const clean = text.trim().replace(/[$\s]/gu, '');
  if (clean === '' || clean === '.') return null;
  if (!PLAIN.test(clean) && !GROUPED.test(clean)) return null;
  const [int = '0', dec = ''] = clean.replace(/,/gu, '').split('.');
  const cents = Number(int || '0') * 100 + Number(dec.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

export const sumCents = (values: readonly Cents[]): Cents => values.reduce((a, b) => a + b, 0);
