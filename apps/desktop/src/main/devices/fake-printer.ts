// Impresora que no existe, para las e2e y para probar a mano en Fedora. Solo en desarrollo y con su propia carpeta de
// datos (POS_DATA_DIR): en la app instalada se ignora siempre.
// Se maneja con el archivo `impresora-simulada.txt` de esa carpeta: «atorada» (apagada: el trabajo se queda) o nada.
// Se porta como la POS80: apagada marca WORK_OFFLINE y nada más. Sin papel no se simula, porque Windows no lo distingue.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrinterSummary } from '@pos/contracts';
import type { PrintDriver, QueueReading } from './printer';

export const FAKE_PRINTER_FILE = 'impresora-simulada.txt';

export interface FakePrinter {
  readonly summary: PrinterSummary;
  readonly driver: PrintDriver;
}

export function createFakePrinter(isPackaged: boolean, env: NodeJS.ProcessEnv): FakePrinter | null {
  const name = env['POS_FAKE_PRINTER'];
  const dataDir = env['POS_DATA_DIR'];
  if (isPackaged || !dataDir || !name) return null;

  const isStuck = (): boolean => {
    try {
      return readFileSync(join(dataDir, FAKE_PRINTER_FILE), 'utf8').trim() === 'atorada';
    } catch {
      return false; // sin archivo, imprime bien
    }
  };
  let jobs = 0;
  const reading = (): QueueReading => {
    const stuck = isStuck();
    if (!stuck) jobs = 0; // al componerse, lo que estaba en la cola sale solo, como en Windows
    return { jobs, jobStatus: 0, printerStatus: 0, attributes: stuck ? 0x440 : 0x40, ms: 0 };
  };
  return {
    summary: { name, description: 'Simulada para pruebas' },
    driver: {
      send: async () => {
        jobs += 1;
        const now = reading();
        return { result: now.jobs > 0 ? 'stuck' : 'printed', reading: now };
      },
      status: async () => reading(),
      cancel: async () => {
        const found = reading().jobs;
        jobs = 0;
        return { found, gone: true };
      },
    },
  };
}
