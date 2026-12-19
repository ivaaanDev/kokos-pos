// La cola de Windows por raw-print.ps1 (winspool, método C del ADR-014): manda, vigila, revisa y cancela.
// Proceso hijo sin pipes (AGENTS, TRAMPAS «Log de 50 GB»): el desenlace es el código de salida y los detalles van en un archivo.

import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, win32 } from 'node:path';
import { PrintError } from './print-error';
import type { PrintDriver, QueueReading } from './printer';

/** Para todo el proceso, con la vigilancia incluida. */
export const RAW_TIMEOUT_MS = 30_000;
/**
 * Cuánto se vigila un trabajo antes de decir «La impresora no respondió». En la caja, el primer pedido tras prender la
 * impresora tarda 6.8 s en salir de la cola; los demás, 0.26 s (docs/C2-VISITA.md, ADR-015).
 */
export const WATCH_MS = 12_000;
export const CANCEL_WAIT_MS = 5_000;

/** Así empiezan los trabajos de esta caja en la cola de Windows. Es lo único que revisa y cancela: los de la v2 no se tocan. */
export const DOC_PREFIX = "Koko's POS ";

export type Spawn = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;
export type ScriptAction = 'send' | 'status' | 'cancel';

/** Ruta absoluta: no depende del PATH de la PC. */
export const powershellPath = (env: NodeJS.ProcessEnv = process.env): string =>
  win32.join(env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

export interface ScriptInput {
  readonly action: ScriptAction;
  readonly printer: string;
  readonly docName: string;
  readonly resultFile: string;
  readonly dataFile?: string;
  readonly waitMs?: number;
}

/**
 * Los nombres y las rutas van como argumentos de `-File`, cada uno en su elemento: PowerShell los recibe como texto y no
 * los interpreta. Nunca `-Command` ni texto armado con ellos.
 */
export const scriptArgs = (script: string, input: ScriptInput): string[] => [
  '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
  '-File', script,
  '-Action', input.action,
  '-PrinterName', input.printer,
  '-DocName', input.docName,
  '-ResultFile', input.resultFile,
  ...(input.dataFile === undefined ? [] : ['-DataFile', input.dataFile]),
  ...(input.waitMs === undefined ? [] : ['-WaitMs', String(input.waitMs)]),
];

/** Los mismos números que documenta raw-print.ps1. */
const STEPS: Readonly<Record<number, string>> = {
  1: 'No se pudo abrir la impresora',
  2: 'Windows no aceptó el trabajo',
  3: 'No se pudo iniciar la página',
  4: 'No se pudieron mandar los datos',
  5: 'Los datos se mandaron incompletos',
  6: 'No se pudo cerrar la página',
  7: 'No se pudo cerrar el trabajo',
  8: 'No se pudo revisar la cola de impresión',
  9: 'No se pudo leer el estado de la impresora',
  10: 'Windows no dejó borrar el trabajo',
};
const SCRIPT_ERRORS: Readonly<Record<number, string>> = {
  1: 'El script de impresión falló',
  2: 'El script no pudo leer los datos',
  3: 'Windows no dejó preparar el script (antivirus o política de la PC)',
};
const OTHER_ERROR = 99_999;
const ERROR_INVALID_PRINTER_NAME = 1801;

const knownStep = (code: number): string | undefined => (code >= 100_000 ? STEPS[Math.floor(code / 100_000)] : undefined);

export function describeExit(code: number): string {
  if (code === 100_000 + ERROR_INVALID_PRINTER_NAME) return 'La impresora ya no está instalada en Windows.';
  const step = knownStep(code);
  if (step) {
    const error = code % 100_000;
    if (error === 0) return `${step}.`;
    return error === OTHER_ERROR ? `${step} (otro error de Windows).` : `${step} (error de Windows ${error}).`;
  }
  return `${SCRIPT_ERRORS[code] ?? 'PowerShell terminó con un error'} (código ${code}).`;
}

/** Con un código que el script no usa (lo cerró otro programa), no se sabe si alcanzó a mandar el trabajo. */
const exitError = (code: number): PrintError =>
  new PrintError(`salida ${code}`, describeExit(code), !knownStep(code) && !SCRIPT_ERRORS[code]);

/** Corre el proceso y devuelve su código de salida. Si se pasa del tiempo, lo mata y no espera más. */
export function runAndWait(command: string, args: readonly string[], timeoutMs: number, spawn: Spawn = nodeSpawn): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore', windowsHide: true, shell: false });
    const timer = setTimeout(() => {
      child.kill();
      reject(new PrintError('tiempo', `Windows no respondió en ${timeoutMs / 1000} segundos.`, true));
    }, timeoutMs);
    child.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(new PrintError(`arranque ${err.code ?? ''}`.trim(), 'No se pudo abrir PowerShell.'));
    });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      if (code === null) reject(new PrintError(`señal ${signal}`, 'PowerShell se cerró antes de terminar.', true));
      else resolve(code);
    });
  });
}

/** El archivo de resultado del script. null si falta o no se entiende. */
export function parseReading(text: string): QueueReading | null {
  const values = new Map(text.split(/\r?\n/u).map((line) => line.split('=', 2) as [string, string | undefined]));
  const read = (key: string): number | null => {
    const value = values.get(key);
    return value !== undefined && /^\d+$/u.test(value) ? Number(value) : null;
  };
  const jobs = read('jobs');
  const jobStatus = read('jobStatus');
  const ms = read('ms');
  if (jobs === null || jobStatus === null || ms === null) return null;
  return { jobs, jobStatus, ms, printerStatus: read('printerStatus'), attributes: read('attributes') };
}

export interface WindowsDriverDeps {
  readonly script: string;
  /** Carpeta solo para esto, dentro de la de datos. Cada corrida usa una subcarpeta y la borra al terminar. */
  readonly tempDir: string;
  readonly onCleanupError: (err: unknown) => void;
  readonly platform?: NodeJS.Platform;
  readonly timeoutMs?: number;
  readonly watchMs?: number;
  readonly spawn?: Spawn;
}

export function createWindowsDriver(deps: WindowsDriverDeps): PrintDriver {
  // Lo que haya dejado un apagón a media impresión. Trae datos de un pedido.
  try {
    rmSync(deps.tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (err) {
    deps.onCleanupError(err);
  }

  async function run(
    input: { action: ScriptAction; printer: string; docName: string; waitMs?: number }, bytes?: Buffer,
  ): Promise<{ code: number; reading: QueueReading | null }> {
    if ((deps.platform ?? process.platform) !== 'win32') throw new PrintError('plataforma', 'La impresión solo funciona en Windows.');
    const dir = join(deps.tempDir, randomUUID());
    const resultFile = join(dir, 'resultado.txt');
    const dataFile = join(dir, 'datos.bin');
    try {
      await mkdir(dir, { recursive: true });
      if (bytes) await writeFile(dataFile, bytes, { flag: 'wx' });
      const args = scriptArgs(deps.script, { ...input, resultFile, ...(bytes ? { dataFile } : {}) });
      const code = await runAndWait(powershellPath(), args, deps.timeoutMs ?? RAW_TIMEOUT_MS, deps.spawn);
      return { code, reading: parseReading(await readFile(resultFile, 'utf8').catch(() => '')) };
    } finally {
      // Un fallo aquí no cambia el resultado de la impresión.
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(deps.onCleanupError);
    }
  }

  return {
    async send(printer, bytes) {
      const { code, reading } = await run({ action: 'send', printer, docName: DOC_PREFIX + randomUUID(), waitMs: deps.watchMs ?? WATCH_MS }, bytes);
      if (code === 0) return { result: 'printed', reading };
      if (code === 10 || code === 11) return { result: 'stuck', reading };
      if (code === 12) return { result: 'cancelled', reading };
      throw exitError(code);
    },
    async status(printer) {
      const { code, reading } = await run({ action: 'status', printer, docName: DOC_PREFIX });
      if (code !== 0) throw exitError(code);
      if (!reading) throw new PrintError('sin resultado', 'No se pudo leer el estado de la impresora.');
      return reading;
    },
    async cancel(printer) {
      const { code, reading } = await run({ action: 'cancel', printer, docName: DOC_PREFIX, waitMs: CANCEL_WAIT_MS });
      if (code !== 0 && code !== 13) throw exitError(code);
      // Sin el archivo no se sabe cuántos había: se supone que el trabajo seguía ahí.
      return { found: reading?.jobs ?? 1, gone: code === 0 };
    },
  };
}
