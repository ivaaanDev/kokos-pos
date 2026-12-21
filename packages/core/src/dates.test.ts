import { describe, expect, it } from 'vitest';
import { businessDate, businessTime, businessToIso, dayRange, formatDate, formatShortDate, formatTime } from './index';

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

  it('la fecha corta dice el año solo si es otro', () => {
    expect(formatShortDate('2026-12-19T20:30:00.000Z', '2026-12-14T18:00:00.000Z')).toBe('sáb 19 dic');
    expect(formatShortDate('2027-01-02T20:30:00.000Z', '2026-12-31T18:00:00.000Z')).toBe('sáb 2 ene 2027');
    expect(formatShortDate('2027-01-01T05:00:00.000Z', '2026-12-31T18:00:00.000Z')).toBe('jue 31 dic'); // en México aún es 2026
  });

  it('un día y una hora de la pizzería van a UTC y regresan iguales', () => {
    expect(businessToIso('2026-12-19', '14:30')).toBe('2026-12-19T20:30:00.000Z');
    expect(businessToIso('2026-12-19', '19:00')).toBe('2026-12-20T01:00:00.000Z'); // en UTC ya es otro día
    expect(businessToIso('2026-12-31', '23:59')).toBe('2027-01-01T05:59:00.000Z');
    expect(businessToIso('2020-07-01', '12:00')).toBe('2020-07-01T17:00:00.000Z'); // cuando había horario de verano
    const iso = '2026-12-20T01:05:00.000Z';
    expect(businessToIso(businessDate(iso), businessTime(iso))).toBe(iso);
  });

  it('un día va de medianoche a medianoche en la pizzería, también al cambiar de mes o de horario', () => {
    expect(dayRange('2026-12-31')).toEqual({ from: '2026-12-31T06:00:00.000Z', to: '2027-01-01T06:00:00.000Z' });
    expect(dayRange('2020-04-05')).toEqual({ from: '2020-04-05T06:00:00.000Z', to: '2020-04-06T05:00:00.000Z' }); // empezó el horario de verano: 23 horas
    for (const date of ['', '2026-02-30', '19/12/2026']) expect(dayRange(date), date).toBeNull();
  });

  it('lo que no es una fecha y hora da null', () => {
    for (const [date, time] of [['', '14:30'], ['2026-12-19', ''], ['2026-02-30', '10:00'], ['2026-12-19', '25:00'], ['19/12/2026', '10:00']]) {
      expect(businessToIso(date!, time!), `${date} ${time}`).toBeNull();
    }
  });

  it('una fecha que no es fecha lanza; no se imprime «NaN»', () => {
    expect(() => businessDate('mañana')).toThrow(RangeError);
  });
});
