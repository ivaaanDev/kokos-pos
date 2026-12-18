import { describe, expect, it } from 'vitest';
import { COLUMNS, COLUMNS_DOUBLE, OPEN_DRAWER, encodeCp1252, encodeCp850, layout, wrapText } from './escpos';

describe('wrapText', () => {
  it('corta por palabras y no pierde ninguna', () => {
    const text = 'Pizza familiar mitad hawaiana y mitad mexicana con orilla de queso y extra champiñón';
    const rows = wrapText(text, 20);
    expect(rows.every((row) => row.length <= 20)).toBe(true);
    expect(rows.join(' ')).toBe(text);
  });

  it('una palabra más larga que el renglón se parte y el texto sigue en el mismo renglón si cabe', () => {
    expect(wrapText('abcdefghij kl', 4)).toEqual(['abcd', 'efgh', 'ij', 'kl']);
    expect(wrapText('abcdef gh', 5)).toEqual(['abcde', 'f gh']);
  });

  it('exactamente el ancho cabe en un renglón; un texto vacío es un renglón vacío', () => {
    expect(wrapText('x'.repeat(COLUMNS), COLUMNS)).toHaveLength(1);
    expect(wrapText('  ', COLUMNS)).toEqual(['']);
  });

  it('un acento separado de su letra cuenta como una sola', () => {
    expect(wrapText('n\u0303'.repeat(4), 4)).toEqual(['ññññ']);
  });
});

describe('layout', () => {
  it('el importe queda pegado a la derecha, en el último renglón', () => {
    const rows = layout([{ left: 'palabra '.repeat(12).trim(), right: '$1,250.00' }]);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.at(-1)?.text).toHaveLength(COLUMNS);
    expect(rows.at(-1)?.text.endsWith(' $1,250.00')).toBe(true);
    expect(rows.slice(0, -1).some((row) => row.text.includes('$'))).toBe(false);
  });

  it('en doble ancho solo caben 24', () => {
    const rows = layout([{ left: 'TOTAL', right: '$1,250.00', double: true }, { text: 'PIZZA '.repeat(9), double: true, center: true }]);
    expect(rows[0]?.text).toHaveLength(COLUMNS_DOUBLE);
    expect(rows.every((row) => row.text.length <= COLUMNS_DOUBLE)).toBe(true);
  });
});

describe('acentos', () => {
  it('CP850: cada letra con su byte', () => {
    expect([...encodeCp850('áéíóúüñ')]).toEqual([0xa0, 0x82, 0xa1, 0xa2, 0xa3, 0x81, 0xa4]);
    expect([...encodeCp850('ÁÉÍÓÚÜÑ¿¡')]).toEqual([0xb5, 0x90, 0xd6, 0xe0, 0xe9, 0x9a, 0xa5, 0xa8, 0xad]);
    expect([...encodeCp850('·')]).toEqual([0xfa]); // «Pagado $200.00 · Resta $345.00»
  });

  it('CP1252: la ñ y la ó son otros bytes', () => {
    expect([...encodeCp1252('ñó')]).toEqual([0xf1, 0xf3]);
  });

  it('lo que no existe en la página y los caracteres de control salen como «?», nunca como comando', () => {
    expect(encodeCp850('a\u001bp\n€😀').toString('latin1')).toBe('a?p???');
  });
});

it('el pulso del cajón lleva la salida y los dos tiempos', () => {
  expect([...OPEN_DRAWER]).toEqual([0x1b, 0x70, 0, 27, 112]);
});
