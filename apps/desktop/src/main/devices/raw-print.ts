// Método C de la prueba de impresión: bytes ESC/POS directos a la cola de Windows con raw-print.ps1 (winspool).
// Proceso hijo sin pipes (AGENTS, TRAMPAS «Log de 50 GB»): el resultado se lee solo del código de salida.

import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, win32 } from 'node:path';
import { PrintError } from './print-error';

export const RAW_TIMEOUT_MS = 30_000;

export type Spawn = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

/** Ruta absoluta: no depende del PATH de la PC. */
export const powershellPath = (env: NodeJS.ProcessEnv = process.env): string =>
  win32.join(env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/**
 * El nombre y la ruta van como argumentos de `-File`, cada uno en su elemento: PowerShell los recibe como texto y no
 * los interpreta. Nunca `-Command` ni texto armado con ellos.
 */
export const rawPrintArgs = (script: string, printer: string, dataFile: string): string[] => [
  '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
  '-File', script,
  '-PrinterName', printer,
  '-DataFile', dataFile,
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
};
const SCRIPT_ERRORS: Readonly<Record<number, string>> = {
  1: 'El script de impresión falló',
  2: 'El script no pudo leer los datos',
  3: 'Windows no dejó preparar el script (antivirus o política de la PC)',
};
const OTHER_ERROR = 99_999;

export function describeExit(code: number): string {
  const step = STEPS[Math.floor(code / 100_000)];
  if (step) {
    const error = code % 100_000;
    if (error === 0) return `${step}.`;
    return error === OTHER_ERROR ? `${step} (otro error de Windows).` : `${step} (error de Windows ${error}).`;
  }
  return `${SCRIPT_ERRORS[code] ?? 'PowerShell terminó con un error'} (código ${code}).`;
}

/** Corre el proceso y espera su código de salida. Si se pasa del tiempo, lo mata y no espera más. */
export function runAndWait(command: string, args: readonly string[], timeoutMs: number, spawn: Spawn = nodeSpawn): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore', windowsHide: true, shell: false });
    const timer = setTimeout(() => {
      child.kill();
      reject(new PrintError('tiempo', `Windows no respondió en ${timeoutMs / 1000} segundos. El ticket puede salir tarde: revisa la cola antes de repetir.`));
    }, timeoutMs);
    child.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(new PrintError(`arranque ${err.code ?? ''}`.trim(), 'No se pudo abrir PowerShell.'));
    });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else if (code === null) reject(new PrintError(`señal ${signal}`, 'PowerShell se cerró antes de terminar.'));
      else reject(new PrintError(`salida ${code}`, describeExit(code)));
    });
  });
}

export interface RawPrintDeps {
  readonly script: string;
  /** Carpeta solo para esto, dentro de la de datos. Se borra completa al terminar. */
  readonly tempDir: string;
  readonly onCleanupError: (err: unknown) => void;
  readonly platform?: NodeJS.Platform;
  readonly timeoutMs?: number;
  readonly spawn?: Spawn;
}

export async function printRaw(printer: string, bytes: Buffer, deps: RawPrintDeps): Promise<void> {
  if ((deps.platform ?? process.platform) !== 'win32') throw new PrintError('plataforma', 'El método C solo funciona en Windows.');
  const dataFile = join(deps.tempDir, `prueba-${randomUUID()}.bin`);
  try {
    await mkdir(deps.tempDir, { recursive: true });
    await writeFile(dataFile, bytes, { flag: 'wx' });
    await runAndWait(powershellPath(), rawPrintArgs(deps.script, printer, dataFile), deps.timeoutMs ?? RAW_TIMEOUT_MS, deps.spawn);
  } finally {
    // Toda la carpeta: también limpia lo que haya dejado un apagón. Un fallo aquí no cambia el resultado de la impresión.
    await rm(deps.tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(deps.onCleanupError);
  }
}
