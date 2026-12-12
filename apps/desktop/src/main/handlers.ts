// Implementación de cada canal del contrato. Aquí no hay lógica de negocio pesada.
// Si agregas un canal a @pos/contracts, TypeScript te obliga a implementarlo aquí.

import { app, type BrowserWindow } from 'electron';
import type { HandlerMap } from './ipc';
import { showMessage } from './dialogs';

export interface AppFlags {
  /** La ventana se recargó sola tras una caída. Main lo apaga a los pocos segundos. */
  recoveredFromCrash: boolean;
}

export function buildHandlers(flags: AppFlags, getWindow: () => BrowserWindow | null): HandlerMap {
  return {
    'app.info': {
      run: () => ({
        version: app.getVersion(),
        isPackaged: app.isPackaged,
        recoveredFromCrash: flags.recoveredFromCrash,
      }),
    },

    // También en la app instalada: la prueba del foco solo tiene sentido en Windows, con el .exe.
    // PENDIENTE (A3): pedir permiso de admin cuando existan usuarios.
    'diag.nativeDialog': {
      run: async () => {
        const win = getWindow();
        if (!win) return { response: -1 };
        const { response } = await showMessage(win, {
          type: 'info',
          title: 'Diálogo nativo de prueba',
          message: 'Diálogo nativo de prueba',
          detail: 'Al cerrarlo, el campo de texto debe aceptar escritura sin presionar Alt ni minimizar.',
          buttons: ['Cerrar'],
        });
        return { response };
      },
    },
    'diag.crashRenderer': {
      devOnly: true,
      run: () => {
        setTimeout(() => getWindow()?.webContents.forcefullyCrashRenderer(), 50);
        return null;
      },
    },
  };
}
