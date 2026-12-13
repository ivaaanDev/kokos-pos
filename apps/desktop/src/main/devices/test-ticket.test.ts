import { describe, expect, it } from 'vitest';
import { COLUMNS, COLUMNS_DOUBLE, CUT, OPEN_DRAWER, encodeCp850, layout } from './escpos';
import { ACCENTS, KITCHEN_LINES, LONG_ITEM, RULER, customerLines, testTicketBytes, testTicketHtml } from './test-ticket';

const AT = new Date('2026-12-13T20:05:00.000Z');
const bytes = testTicketBytes(AT);

/** Dónde empieza cada aparición. */
const positions = (needle: Buffer): number[] => {
  const found: number[] = [];
  for (let i = bytes.indexOf(needle); i !== -1; i = bytes.indexOf(needle, i + 1)) found.push(i);
  return found;
};
const GS_V = Buffer.from([0x1d, 0x56]);
const ESC_P = Buffer.from([0x1b, 0x70]);

describe('bytes del ticket de prueba (método C)', () => {
  it('corta dos veces: tras el ticket del cliente y al final', () => {
    const cuts = positions(GS_V);
    expect(cuts).toHaveLength(2);
    expect(bytes.subarray(-CUT.length)).toEqual(CUT);
    const kitchen = bytes.indexOf(encodeCp850('ORDEN DE COCINA'));
    expect(bytes.indexOf(encodeCp850('TOTAL'))).toBeLessThan(cuts[0]!);
    expect(kitchen).toBeGreaterThan(cuts[0]!);
    expect(kitchen).toBeLessThan(cuts[1]!);
  });

  it('abre el cajón una sola vez, antes del primer corte y después del ticket del cliente', () => {
    expect(positions(OPEN_DRAWER)).toHaveLength(1);
    const drawer = bytes.indexOf(OPEN_DRAWER);
    // Los tiempos del pulso (27 y 112) son los mismos bytes que ESC p: se quita el comando completo y no debe quedar otro.
    const rest = Buffer.concat([bytes.subarray(0, drawer), bytes.subarray(drawer + OPEN_DRAWER.length)]);
    expect(rest.includes(ESC_P)).toBe(false);
    expect(drawer).toBeGreaterThan(bytes.indexOf(encodeCp850('TOTAL')));
    expect(drawer).toBeLessThan(positions(GS_V)[0]!);
  });

  it('inicia la impresora y elige CP850 antes del primer acento', () => {
    expect([...bytes.subarray(0, 7)]).toEqual([0x1b, 0x40, 0x1c, 0x2e, 0x1b, 0x74, 2]);
    expect(bytes.findIndex((b) => b >= 0x80)).toBeGreaterThan(6);
  });

  it('prueba las tres páginas de códigos y vuelve a CP850 para la cocina', () => {
    const pages = positions(Buffer.from([0x1b, 0x74])).map((i) => bytes[i + 2]);
    expect(pages).toEqual([2, 2, 16, 19, 2]);
    expect(positions(encodeCp850(ACCENTS)).length).toBeGreaterThanOrEqual(3);
    expect(positions(Buffer.from(ACCENTS, 'latin1'))).toHaveLength(1);
  });
});

describe('renglones', () => {
  const rows = layout([...customerLines('Método', AT), ...KITCHEN_LINES]);

  it('ninguno pasa de 48, o de 24 en doble ancho, y todos se pueden imprimir', () => {
    for (const row of rows) {
      expect(row.text.length, row.text).toBeLessThanOrEqual(row.double ? COLUMNS_DOUBLE : COLUMNS);
      expect(encodeCp850(row.text).toString('latin1').split('?').length, row.text).toBe(row.text.split('?').length);
    }
  });

  it('la regla mide 48 y el artículo largo conserva sus palabras', () => {
    expect(RULER).toHaveLength(48);
    expect(rows.some((row) => row.text === RULER)).toBe(true);
    const start = rows.findIndex((row) => row.text.startsWith('1 x Pizza familiar mitad'));
    const printed = rows.slice(start, start + 3).map((row) => row.text).join(' ').replace(/\s+/g, ' ');
    expect(printed.startsWith(`${LONG_ITEM} $812.00`)).toBe(true);
  });

  it('la cocina lleva el folio grande y ningún precio', () => {
    const kitchen = layout(KITCHEN_LINES);
    expect(kitchen.find((row) => row.text.includes('FOLIO'))).toMatchObject({ double: true });
    expect(kitchen.some((row) => row.text.includes('$'))).toBe(false);
  });

  it('la hora es la de México', () => {
    expect(rows.some((row) => row.text.includes('14:05'))).toBe(true);
  });
});

describe('HTML (método A)', () => {
  const html = testTicketHtml(AT);

  it('son dos páginas con los mismos renglones que los bytes', () => {
    expect(html.match(/<section>/g)).toHaveLength(2);
    const escape = (text: string) => text.replace(/'/g, '&#39;');
    for (const row of layout([...customerLines('Método A: driver de Windows', AT), ...KITCHEN_LINES])) {
      expect(html).toContain(`>${escape(row.text)}</div>`);
    }
  });

  it('no puede correr scripts', () => {
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain('<script');
  });
});
