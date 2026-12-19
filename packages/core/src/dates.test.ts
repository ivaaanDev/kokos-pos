import { describe, expect, it } from 'vitest';
import { businessDate, formatDate, formatTime } from './index';

describe('fechas en la hora de la pizzería', () => {
  it('el día de negocio cambia a medianoche en México, no en UTC', () => {
    expect(businessDate('2026-12-19T05:59:59.999Z')).toBe('2026-12-18');
    expect(businessDate('2026-12-19T06:00:00.000Z')).toBe('2026-12-19');
    expect(businessDate('2027-01-01T05:00:00.000Z')).toBe('2026-12-31');
  });

  it('usa el formato de DISENO', () => {
    expect(formatDate('2026-12-19T20:30:00.000Z')).toBe('sáb 19 dic 2026');
    expect(formatDate('2026-12-19T03:00:00.000Z')).toBe('vie 18 dic 2026');
    expect(formatDate('2027-01-06T18:00:00.000Z')).toBe('mié 6 ene 2027');
  });

  it('las horas son de 12, con a. m. y p. m., y espacios normales', () => {
    expect(formatTime('2026-12-19T20:30:00.000Z')).toBe('2:30 p. m.');
    expect(formatTime('2026-12-19T06:05:00.000Z')).toBe('12:05 a. m.');
    expect(formatTime('2026-12-19T18:00:00.000Z')).toBe('12:00 p. m.');
    expect(formatTime('2026-12-19T17:59:00.000Z')).toBe('11:59 a. m.');
  });

  it('una fecha que no es fecha lanza; no se imprime «NaN»', () => {
    expect(() => businessDate('mañana')).toThrow(RangeError);
  });
});
