// Implementación de cada canal del contrato. Aquí no hay lógica de negocio pesada.
// Si agregas un canal a @pos/contracts, TypeScript te obliga a implementarlo aquí.
// Por omisión cada canal pide sesión (access.ts); los públicos dicen `auth: 'publico'`.

import { app, type BrowserWindow } from 'electron';
import type { HandlerMap } from './ipc';
import { showMessage, showOpenFolder } from './dialogs';
import type { AppServices } from './services';
import type { BackupService } from './services/backup';
import type { CashService } from './services/cash';
import type { HistoryService } from './services/history';
import type { PrintingService } from './services/printing';
import type { SaleService } from './services/sale';

export interface AppFlags {
  /** La ventana se recargó sola tras una caída. Main lo apaga a los pocos segundos. */
  recoveredFromCrash: boolean;
}

export function buildHandlers(
  flags: AppFlags, s: AppServices, getWindow: () => BrowserWindow | null, printing: PrintingService, sale: SaleService,
  cash: CashService, backup: BackupService, history: HistoryService,
): HandlerMap {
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

    'orders.save': { permission: 'comanda.crear', run: (input) => sale.save(input) },
    'orders.charge': { permission: 'venta.cobrar', run: (input) => sale.charge(input) },
    'orders.list': { run: () => sale.list() },
    'orders.get': { run: ({ id }) => sale.detail(id) },
    'orders.collect': { permission: 'venta.cobrar', run: (input) => sale.collect(input) },
    'orders.update': { permission: 'comanda.crear', run: (input) => sale.update(input) },
    'orders.setDelivered': { permission: 'comanda.crear', run: ({ id, delivered }) => { sale.setDelivered(id, delivered); return null; } },
    // El permiso depende de si ya estaba pagado: lo revisa OrderService.
    'orders.cancel': { run: (input) => sale.cancel(input) },
    'orders.correctMethod': { permission: 'venta.metodoPago', run: (input) => { sale.correctMethod(input); return null; } },
    'orders.printBill': { permission: 'comanda.crear', run: ({ id }) => { sale.printBill(id); return null; } },
    'orders.sendKitchen': { permission: 'comanda.crear', run: ({ id }) => { sale.sendKitchen(id); return null; } },
    'orders.reprintKitchen': { permission: 'venta.reimprimir', run: ({ id }) => { sale.reprintKitchen(id); return null; } },
    'orders.reprintTicket': { permission: 'venta.reimprimir', run: ({ id }) => { sale.reprintTicket(id); return null; } },

    'history.day': { permission: 'venta.verDelDia', run: ({ date }) => history.day(date) },
    'history.search': { permission: 'venta.verDelDia', run: ({ text }) => history.search(text) },
    'history.order': { permission: 'venta.verDelDia', run: ({ id }) => history.order(id) },

    'sale.get': { run: () => sale.state() },
    'sale.keep': { run: (draft) => { sale.keep(draft); return null; } },
    'sale.keepEdit': { run: (edit) => { sale.keepEdit(edit); return null; } },
    'sale.minDeposit': { run: () => s.minDeposit() },
    'sale.setMinDeposit': { permission: 'config.admin', run: ({ cents }) => s.setMinDeposit(cents) },

    'cash.status': { run: () => cash.status() },
    // Sin `caja.verEsperado` responde sin importes: lo recorta CashService.
    'cash.cut': { run: () => cash.cut() },
    'cash.open': { permission: 'caja.abrir', run: (input) => cash.open(input) },
    'cash.moveIn': { permission: 'caja.entrada', run: (input) => cash.moveIn(input) },
    'cash.moveOut': { permission: 'caja.salida', run: (input) => cash.moveOut(input) },
    'cash.count': { permission: 'caja.corte', run: ({ id }) => cash.count(id) },
    'cash.close': { permission: 'caja.corte', run: (input) => cash.close(input) },
    'cash.history': { permission: 'caja.verEsperado', run: () => cash.history() },
    'cash.historyDetail': { permission: 'caja.verEsperado', run: ({ id }) => cash.historyDetail(id) },
    'cash.reprint': { permission: 'caja.verEsperado', run: ({ id }) => cash.reprint(id) },

    // Ver el estado y cancelar, cualquiera con sesión: el ticket atorado lo resuelve quien está cobrando.
    'printer.status': { run: () => printing.status() },
    'printer.cancelPending': { run: () => printing.cancelPending() },
    'printer.dismissNotice': { run: () => printing.dismissNotice() },
    'printer.list': { permission: 'config.admin', run: () => printing.list() },
    'printer.select': { permission: 'config.admin', run: ({ printer }) => printing.select(printer) },

    'backup.status': { permission: 'config.admin', run: () => backup.status() },
    'backup.now': { permission: 'config.admin', run: () => backup.manual() },
    'backup.pickFolder': {
      permission: 'config.admin',
      run: async () => {
        const folder = await showOpenFolder(getWindow(), 'Elegir la carpeta de respaldos');
        return folder === null ? backup.status() : backup.setFolder(folder);
      },
    },
    'backup.useDefaultFolder': { permission: 'config.admin', run: () => backup.useDefaultFolder() },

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

    // También en la app instalada: se prueba con la impresora real.
    'diag.printSample': { permission: 'config.admin', run: () => printing.printSample() },
    'diag.printerFlags': { permission: 'config.admin', run: async () => ({ text: await printing.readFlags() }) },
  };
}
