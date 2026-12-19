// Traduce lo que Windows dice de la impresora (GetPrinter) a algo que se entienda en la caja.
// La POS80 solo avisa que está apagada o sin cable, con el atributo WORK_OFFLINE; su estado siempre es 0x0, también sin
// papel o con la tapa abierta (ADR-015). Las demás banderas quedan para un driver que sí las llene.

import type { QueueReading } from './printer';

const PRINTER_ATTRIBUTE_WORK_OFFLINE = 0x400;

/** PRINTER_STATUS_*, en el orden en que conviene decirlos: primero lo que se arregla con la mano. */
const PROBLEMS: ReadonlyArray<readonly [flag: number, text: string]> = [
  [0x10, 'Sin papel'],
  [0x40_0000, 'Tapa abierta'],
  [0x8, 'Papel atorado'],
  [0x40, 'Problema con el papel'],
  [0x80, 'Apagada o desconectada'],
  [0x1000, 'No disponible'],
  [0x1, 'En pausa'],
  [0x10_0000, 'Necesita atención'],
  [0x2, 'Marca un error'],
  [0x4, 'Se está borrando de Windows'],
];

/** El problema que Windows reporta, o null si no reporta ninguno. */
export function printerProblem({ printerStatus, attributes }: Pick<QueueReading, 'printerStatus' | 'attributes'>): string | null {
  const status = printerStatus ?? 0;
  for (const [flag, text] of PROBLEMS) if ((status & flag) !== 0) return text;
  return ((attributes ?? 0) & PRINTER_ATTRIBUTE_WORK_OFFLINE) !== 0 ? 'Apagada o desconectada' : null;
}

const hex = (value: number | null): string => (value === null ? 'sin-leer' : `0x${value.toString(16)}`);

/** Las banderas crudas, para el log y Diagnóstico. */
export const formatReading = (r: QueueReading): string =>
  `trabajos=${r.jobs} trabajo=${hex(r.jobStatus)} impresora=${hex(r.printerStatus)} atributos=${hex(r.attributes)} cola=${r.ms}ms`;
