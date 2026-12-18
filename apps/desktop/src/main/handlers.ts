// Implementación de cada canal del contrato. Aquí no hay lógica de negocio pesada.
// Si agregas un canal a @pos/contracts, TypeScript te obliga a implementarlo aquí.
// Por omisión cada canal pide sesión (access.ts); los públicos dicen `auth: 'publico'`.

import { app, type BrowserWindow } from 'electron';
import type { HandlerMap } from './ipc';
import type { PrintTest } from './devices/print-test';
import { showMessage } from './dialogs';
import type { AppServices } from './services';

export interface AppFlags {
  /** La ventana se recargó sola tras una caída. Main lo apaga a los pocos segundos. */
  recoveredFromCrash: boolean;
}

export function buildHandlers(flags: AppFlags, s: AppServices, getWindow: () => BrowserWindow | null, printTest: PrintTest): HandlerMap {
  return {
    'app.info': {
      auth: 'publico',
      allowWithoutBranch: true, // no lee la base: versión y aviso de recuperación
      run: () => ({
        version: app.getVersion(),
        isPackaged: app.isPackaged,
        recoveredFromCrash: flags.recoveredFromCrash,
      }),
    },

    'setup.status': { auth: 'publico', allowWithoutBranch: true, run: () => s.setupStatus() },
    'setup.createBranch': { auth: 'publico', allowWithoutBranch: true, run: (input) => s.createBranch(input) },
    'setup.createFirstAdmin': { auth: 'publico', run: (input) => s.createFirstAdmin(input) },

    'auth.operators': { auth: 'publico', run: () => s.auth.listOperators() },
    'auth.login': { auth: 'publico', run: ({ operatorId, password }) => s.auth.login(operatorId, password) },
    'auth.current': { auth: 'publico', run: () => s.auth.current() },
    'auth.logout': { allowWhileMustChange: true, run: () => { s.auth.logout(); return null; } },
    'auth.changePassword': { allowWhileMustChange: true, run: ({ current, next }) => s.auth.changePassword(current, next) },

    'users.list': { permission: 'usuarios.admin', run: () => s.users.list() },
    'users.create': { permission: 'usuarios.admin', run: (input) => s.users.create(input) },
    'users.update': { permission: 'usuarios.admin', run: (input) => s.users.update(input) },
    'users.setPassword': { permission: 'usuarios.admin', run: ({ id, password }) => s.users.setPassword(id, password) },
    'users.setActive': { permission: 'usuarios.admin', run: ({ id, active }) => s.users.setActive(id, active) },
    'users.unlock': { permission: 'usuarios.admin', run: ({ id }) => s.users.unlock(id) },

    // Leer el catálogo pide solo sesión (desde la E lo usa la venta); cambiarlo, `catalogo.editar`.
    'catalog.get': { run: () => s.catalog.get() },
    'catalog.saveCategory': { permission: 'catalogo.editar', run: (input) => s.catalog.saveCategory(input) },
    'catalog.saveProduct': { permission: 'catalogo.editar', run: (input) => s.catalog.saveProduct(input) },
    'catalog.saveGroup': { permission: 'catalogo.editar', run: (input) => s.catalog.saveGroup(input) },
    'catalog.saveModifier': { permission: 'catalogo.editar', run: (input) => s.catalog.saveModifier(input) },
    'catalog.saveZone': { permission: 'catalogo.editar', run: (input) => s.catalog.saveZone(input) },
    'catalog.setActive': { permission: 'catalogo.editar', run: ({ entity, id, active }) => { s.catalog.setActive(entity, id, active); return null; } },

    // También en la app instalada: la prueba del foco solo tiene sentido en Windows, con el .exe.
    'diag.nativeDialog': {
      permission: 'config.admin',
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
      permission: 'config.admin',
      run: () => {
        setTimeout(() => getWindow()?.webContents.forcefullyCrashRenderer(), 50);
        return null;
      },
    },

    // También en la app instalada: se mide con la impresora real (C1).
    'diag.printers': { permission: 'config.admin', run: () => printTest.printers() },
    'diag.printTest': {
      permission: 'config.admin',
      run: async (input) => {
        const result = await printTest.run(input);
        const win = getWindow();
        if (!result.ok && win) {
          await showMessage(win, {
            type: 'warning',
            title: 'Prueba de impresora',
            message: 'No se pudo imprimir la prueba.',
            detail: result.message,
            buttons: ['Cerrar'],
          });
        }
        return result;
      },
    },
  };
}
