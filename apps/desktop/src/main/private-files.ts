// En Linux, lo que guarda la caja solo lo lee su usuario: carpetas 0700 y archivos 0600 (pendiente que dejó Mostrador).
// En Windows no aplica: ahí la carpeta de datos ya es solo del usuario y `chmod` únicamente cambia «solo lectura».

import { chmodSync, mkdirSync } from 'node:fs';

function chmodQuiet(path: string, mode: number): void {
  if (process.platform === 'win32') return;
  try {
    chmodSync(path, mode);
  } catch {
    // Un disco sin permisos de Linux (una USB) o un archivo ajeno: no es motivo para detener la caja.
  }
}

/** Crea la carpeta si falta y la deja en 0700. Solo para carpetas de la app, nunca para una que eligió la persona. */
export function makePrivateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodQuiet(dir, 0o700);
}

export const makePrivateFile = (file: string): void => chmodQuiet(file, 0o600);
