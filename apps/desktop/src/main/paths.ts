import { app } from 'electron';
import { join } from 'node:path';

/**
 * Carpeta de datos propia (ADR-009): %APPDATA%\KokosPOS en Windows. Se fija aquí y no se deriva del productName,
 * para que la ruta no lleve el apóstrofo de «Koko's POS» ni dependa de un package.json. Nunca coincide con la de la
 * v2 (~/kokopos ni %APPDATA%\kokos-pos).
 */
export const DATA_DIR_NAME = 'KokosPOS';

export interface AppPaths {
  /** Carpeta de datos del usuario (%APPDATA%\KokosPOS en Windows). Nunca junto al .exe. */
  readonly data: string;
  readonly database: string;
  /** Respaldos dentro de los datos: los de antes de migrar y la copia interna de cada respaldo. */
  readonly backups: string;
  /** Carpeta externa de respaldos por omisión, fuera de los datos: Documentos\KokosPOS\Respaldos. */
  readonly externalBackups: string;
  /** Migraciones de drizzle. Dentro del .asar en la app instalada (fs puede leerlo). */
  readonly migrations: string;
  /** Datos temporales de cada impresión. Se borran al terminar. */
  readonly printTemp: string;
  /** Script de winspool. En la app instalada va en `resources/`, fuera del .asar: PowerShell no puede leerlo dentro. */
  readonly rawPrintScript: string;
}

/**
 * Fija la carpeta de datos. Solo en desarrollo:
 *   - los datos van a "KokosPOS (desarrollo)" para no mezclarse con la app instalada en la misma PC;
 *   - POS_DATA_DIR permite aislarlos aún más (pruebas e2e).
 * Debe llamarse antes de pedir el candado de instancia única, porque el candado vive en userData.
 */
export function applyDataDir(): void {
  const base = join(app.getPath('appData'), DATA_DIR_NAME);
  if (app.isPackaged) {
    app.setPath('userData', base);
    return;
  }
  const override = process.env['POS_DATA_DIR'];
  app.setPath('userData', override || `${base} (desarrollo)`);
}

export function resolvePaths(): AppPaths {
  const data = app.getPath('userData');
  return {
    data,
    database: join(data, 'datos', 'caja.db'),
    backups: join(data, 'respaldos'),
    externalBackups: externalBackupsDir(app.isPackaged, process.env, data, () => app.getPath('documents')),
    migrations: join(app.getAppPath(), 'drizzle'),
    printTemp: join(data, 'impresion'),
    rawPrintScript: join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'), 'raw-print.ps1'),
  };
}

/**
 * En desarrollo y en las pruebas no se ensucia Documentos: POS_BACKUP_DIR, o una carpeta hermana de los datos.
 * En la app instalada POS_BACKUP_DIR se ignora siempre.
 */
export function externalBackupsDir(isPackaged: boolean, env: NodeJS.ProcessEnv, data: string, documents: () => string): string {
  if (isPackaged) return join(documents(), DATA_DIR_NAME, 'Respaldos');
  return env['POS_BACKUP_DIR'] || `${data} (respaldos externos)`;
}
