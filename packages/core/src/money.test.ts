import { describe, expect, it } from 'vitest';
import { assertCents, formatMXN, parsePesos, sumCents } from './index';

describe('parsePesos', () => {
  it('acepta pesos con o sin centavos, signo y comas de miles', () => {
    expect(parsePesos('45')).toBe(4500);
    expect(parsePesos('45.5')).toBe(4550);
    expect(parsePesos('45.50')).toBe(4550);
    expect(parsePesos('.5')).toBe(50);
    expect(parsePesos('0')).toBe(0);
    expect(parsePesos('1200')).toBe(120000);
    expect(parsePesos('$1,200.00')).toBe(120000);
    expect(parsePesos(' $ 1,250 ')).toBe(125000);
    expect(parsePesos('1,000,000.01')).toBe(100000001);
  });

  it('la coma es de miles: «45,50» no es $45.50', () => {
    expect(parsePesos('45,50')).toBeNull();
    expect(parsePesos('45,5')).toBeNull();
    expect(parsePesos('1,2000')).toBeNull();
    expect(parsePesos(',500')).toBeNull();
    expect(parsePesos('1,200,00')).toBeNull();
  });

  it('rechaza vacíos, negativos, letras y más de dos decimales', () => {
    for (const text of ['', '   ', '.', '$', '-5', '5.123', 'abc', '5a', '1.2.3', '1e3']) {
      expect(parsePesos(text), text).toBeNull();
    }
  });
});

describe('formatMXN', () => {
  it('da el formato de México', () => {
    expect(formatMXN(125000)).toBe('$1,250.00');
    expect(formatMXN(0)).toBe('$0.00');
    expect(formatMXN(2550)).toBe('$25.50');
  });
});

describe('centavos', () => {
  it('assertCents solo acepta enteros', () => {
    expect(() => assertCents(100)).not.toThrow();
    expect(() => assertCents(1.5)).toThrow(/entero/);
  });

  it('sumCents suma', () => {
    expect(sumCents([100, 250, 0])).toBe(350);
    expect(sumCents([])).toBe(0);
  });
});
