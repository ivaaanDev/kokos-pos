// Impresora que no existe, para las e2e y para probar a mano en Fedora. Solo en desarrollo y con su propia carpeta de
// datos (POS_DATA_DIR): en la app instalada se ignora siempre.
// Se maneja con el archivo `impresora-simulada.txt` de esa carpeta: «atorada» (apagada: el trabajo se queda) o nada.
// El texto de cada trabajo que recibe queda en `impresiones/NNN-<pedido>.txt`, también si se atora o se cancela.
// Se porta como la POS80: apagada marca WORK_OFFLINE y nada más. Sin papel no se simula, porque Windows no lo distingue.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeText } from '@pos/core';
import type { PrinterSummary } from '@pos/contracts';
import { codePage, CP850, CUT, INIT, OPEN_DRAWER, PAGE_CP850 } from './escpos';
import type { PrintDriver, QueueReading } from './printer';

export const FAKE_PRINTER_FILE = 'impresora-simulada.txt';
export const FAKE_PRINTS_DIR = 'impresiones';

const LETTERS = new Map(Object.entries(CP850).map(([char, code]) => [code, char]));
/** Lo que cada comando deja en el texto. El tamaño y las negritas no se ven. */
const COMMANDS: ReadonlyArray<readonly [Buffer, string]> = [
  [CUT, '[CORTE]\n'],
  [OPEN_DRAWER, '[CAJÓN]\n'],
  [INIT, ''],
  [codePage(PAGE_CP850), ''],
  ...[0x00, 0x11].map((size) => [Buffer.from([0x1d, 0x21, size]), ''] as const),
  ...[0, 1].map((bold) => [Buffer.from([0x1b, 0x45, bold]), ''] as const),
];

/** Los bytes de un trabajo como texto: lo que de verdad se manda. Un byte que la caja no debería mandar sale como «[0x1b]». */
export function printedText(bytes: Buffer): string {
  let text = '';
  for (let at = 0; at < bytes.length;) {
    const command = COMMANDS.find(([code]) => bytes.subarray(at, at + code.length).equals(code));
    if (command) {
      text += command[1];
      at += command[0].length;
      continue;
    }
    const byte = bytes[at]!;
    text += byte === 0x0a || (byte >= 0x20 && byte < 0x7f) ? String.fromCharCode(byte) : (LETTERS.get(byte) ?? `[0x${byte.toString(16).padStart(2, '0')}]`);
    at += 1;
  }
  return text;
}

/** Sigue la cuenta de los que ya están, también al reabrir. Solo para quien usa la PC: un papel lleva nombres y direcciones. */
function savePrint(dataDir: string, label: string, bytes: Buffer): void {
  const dir = join(dataDir, FAKE_PRINTS_DIR);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const last = Math.max(0, ...readdirSync(dir).map((name) => Number(/^(\d+)-/.exec(name)?.[1] ?? 0)));
  const name = normalizeText(label).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trabajo';
  writeFileSync(join(dir, `${String(last + 1).padStart(3, '0')}-${name}.txt`), printedText(bytes), { flag: 'wx', mode: 0o600 });
}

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
      send: async (_printer, bytes, label = '') => {
        savePrint(dataDir, label, bytes);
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
