import { describe, expect, it } from 'vitest';
import { formatReading, printerProblem } from './printer-status';

describe('lo que Windows dice de la impresora', () => {
  it.each([
    [0, 0, null],
    [0, 0x840, null], // atributos normales
    [0x10, 0, 'Sin papel'],
    [0x80, 0, 'Apagada o desconectada'],
    [0, 0x400, 'Apagada o desconectada'],
    [0x40_0000, 0, 'Tapa abierta'],
    [0x1, 0, 'En pausa'],
    [0x2 | 0x10, 0x400, 'Sin papel'], // varios a la vez: primero lo que se arregla con la mano
    [null, null, null],
  ])('estado %s y atributos %s: %s', (printerStatus, attributes, problem) => {
    expect(printerProblem({ printerStatus, attributes })).toBe(problem);
  });

  it('imprimiendo u ocupada no es un problema', () => {
    for (const flag of [0x200, 0x400, 0x4000]) expect(printerProblem({ printerStatus: flag, attributes: 0 })).toBeNull();
  });

  it('las banderas crudas van en hexadecimal', () => {
    expect(formatReading({ jobs: 1, jobStatus: 0x40, printerStatus: 0x10, attributes: null, ms: 8000 }))
      .toBe('trabajos=1 trabajo=0x40 impresora=0x10 atributos=sin-leer cola=8000ms');
  });
});
