// Prueba de impresora de Diagnóstico (C1). Solo mide: la impresión de verdad va detrás de `Printer` (C2).
// Que un método responda bien significa que Windows aceptó el trabajo, no que el papel salió.

import type { PrinterSummary, PrintMethod, PrintTestResult } from '@pos/contracts';
import { PosError } from '../errors';
import type { Logger } from '../log';
import { PrintError } from './print-error';
import { testTicketBytes, testTicketHtml } from './test-ticket';

export interface PrintTest {
  printers(): Promise<PrinterSummary[]>;
  run(input: { method: PrintMethod; printer: string }): Promise<PrintTestResult>;
}

export interface PrintTestDeps {
  readonly log: Pick<Logger, 'info' | 'warn' | 'error'>;
  readonly listPrinters: () => Promise<PrinterSummary[]>;
  readonly printHtml: (printer: string, html: string) => Promise<void>;
  readonly printRaw: (printer: string, bytes: Buffer) => Promise<void>;
}

/**
 * Impresora que no existe, para las e2e: la pantalla se prueba sin imprimir nada. Solo en desarrollo y con su propia
 * carpeta de datos (POS_DATA_DIR). En la app instalada se ignora siempre.
 */
export function fakePrinter(isPackaged: boolean, env: NodeJS.ProcessEnv): PrinterSummary | null {
  const name = env['POS_FAKE_PRINTER'];
  if (isPackaged || !env['POS_DATA_DIR'] || !name) return null;
  return { name, description: 'Simulada para pruebas' };
}

export function createPrintTest(deps: PrintTestDeps): PrintTest {
  let running = false;
  return {
    printers: () => deps.listPrinters(),
    async run({ method, printer }) {
      const entry = (ms: number, result: string) =>
        `[impresión] método=${method} impresora=${JSON.stringify(printer)} ms=${ms} resultado=${result}`;
      if (running) {
        deps.log.warn(entry(0, 'rechazada (hay otra prueba en curso)'));
        throw new PosError('CONFLICTO', 'Espera a que termine la prueba anterior.');
      }
      running = true;
      try {
        // El nombre llega de la ventana: solo vale si Windows lo tiene instalado.
        if (!(await deps.listPrinters()).some((p) => p.name === printer)) {
          deps.log.warn(entry(0, 'rechazada (no está instalada)'));
          throw new PosError('NO_ENCONTRADO', 'Esa impresora ya no está instalada. Actualiza la lista.');
        }
        // Solo el envío: buscar la impresora no cuenta.
        const started = performance.now();
        const elapsed = () => Math.round(performance.now() - started);
        try {
          if (method === 'raw') await deps.printRaw(printer, testTicketBytes(new Date()));
          else await deps.printHtml(printer, testTicketHtml(new Date()));
          const ms = elapsed();
          deps.log.info(entry(ms, 'ok'));
          return { ok: true, ms, message: 'Windows aceptó el ticket. Revisa el papel.' };
        } catch (err) {
          const ms = elapsed();
          if (err instanceof PrintError) {
            deps.log.error(entry(ms, `falló (${err.reason})`));
            return { ok: false, ms, message: err.message };
          }
          deps.log.error(entry(ms, 'falló'), err);
          return { ok: false, ms, message: 'Ocurrió un error inesperado. Quedó registrado en el log.' };
        }
      } finally {
        running = false;
      }
    },
  };
}
