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
  /** Respaldos automáticos (por ahora, solo el previo a migrar). */
  readonly backups: string;
  /** Migraciones de drizzle. Dentro del .asar en la app instalada (fs puede leerlo). */
  readonly migrations: string;
  /** Datos temporales de la prueba de impresión (C1). Se borra al terminar cada una. */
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
    migrations: join(app.getAppPath(), 'drizzle'),
    printTemp: join(data, 'impresion'),
    rawPrintScript: join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'), 'raw-print.ps1'),
  };
}
