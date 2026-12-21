import { app, dialog, session, type BrowserWindow, type MessageBoxOptions } from 'electron';
import { buildHandlers, type AppFlags } from './handlers';
import { MigrationFailedError, openDatabase, type OpenedDatabase } from './db';
import { registerIpc } from './ipc';
import { initLog, log } from './log';
import { applyDataDir, resolvePaths } from './paths';
import { createMainWindow } from './window';
import { showMessage } from './dialogs';
import { createFakePrinter } from './devices/fake-printer';
import { createWindowsDriver } from './devices/raw-print';
import { createAudit } from './services/audit';
import { BackupService } from './services/backup';
import { CashService } from './services/cash';
import { createServices, type Emit } from './services';
import { HistoryService } from './services/history';
import { PrintingService } from './services/printing';
import { SaleService } from './services/sale';
import { ensureDeviceId } from './services/station';

const APP_TITLE = "Koko's POS";

function migrationFailedBox(err: MigrationFailedError, logPath: string): MessageBoxOptions {
  const rutas = [
    err.backup ? `Respaldo: ${err.backup}` : null,
    err.failedCopy ? `Base que falló: ${err.failedCopy}` : null,
    `Registro: ${logPath}`,
  ].filter((x): x is string => x !== null);
  let message: string;
  let advice: string;
  if (err.restored) {
    message = 'No se pudo actualizar la base de datos. Tus datos están a salvo: se restauró el respaldo.';
    advice = 'Reinstala la versión anterior y llama a soporte.';
  } else if (err.backup === null) {
    message = 'No se pudo preparar la base de datos. No se perdió ningún dato porque estaba vacía.';
    advice = 'Reinstala la versión anterior y llama a soporte.';
  } else {
    message = 'No se pudo actualizar la base de datos ni restaurar el respaldo automáticamente.';
    advice = 'No borres nada; llama a soporte.';
  }
  return { type: 'error', title: APP_TITLE, message, detail: [advice, ...rutas].join('\n\n'), buttons: ['Cerrar la app'] };
}

applyDataDir();
app.setAppUserModelId('mx.kokos.pos');

// Una sola instancia: dos procesos pelearían por la base y por la impresora.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  initLog();
  let mainWindow: BrowserWindow | null = null;
  const flags: AppFlags = { recoveredFromCrash: false };
  // Referencia viva a la base mientras la app corre. Los servicios la reciben de aquí.
  let database: OpenedDatabase | null = null;
  let printing: PrintingService | null = null;
  let backup: BackupService | null = null;

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.on('window-all-closed', () => app.quit());

  app.on('will-quit', () => {
    printing?.stop();
    backup?.stop();
    database?.sqlite.close();
    database = null;
  });

  app.on('child-process-gone', (_event, details) => log.warn('[app] proceso auxiliar caído', details));

  app.whenReady().then(async () => {
    const paths = resolvePaths();
    log.info(`[app] v${app.getVersion()} datos en ${paths.data}`);

    // Sin permisos de navegador (cámara, micrófono, USB/HID/serial desde la ventana…).
    // El hardware lo maneja main.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.setDevicePermissionHandler(() => false);

    try {
      const opened = openDatabase(paths.database, paths.migrations, paths.backups);
      database = opened;
      if (opened.integrity !== 'ok') log.error('[base] revisión de integridad falló', opened.integrity);
      if (opened.preMigrationBackup) log.info(`[base] respaldo antes de migrar: ${opened.preMigrationBackup}`);
    } catch (err) {
      if (!(err instanceof MigrationFailedError)) throw err;
      log.error('[base] falló la migración', err);
      await showMessage(null, migrationFailedBox(err, log.transports.file.getFile().path));
      app.exit(1);
      return;
    }

    const emit: Emit = (event, payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(event, payload);
    };
    ensureDeviceId(database.db);
    const audit = createAudit(database.db, log);
    const services = createServices({ db: database.db, audit, emit });

    const onOrdersChanged = (): void => emit('orders.changed', null);
    const fake = createFakePrinter(app.isPackaged, process.env);
    printing = new PrintingService({
      db: database.db,
      session: services.auth,
      audit,
      log,
      emit: (status) => emit('printer.changed', status),
      onOrdersChanged,
      driver: fake?.driver ?? createWindowsDriver({
        script: paths.rawPrintScript,
        tempDir: paths.printTemp,
        onCleanupError: (err) => log.warn('[impresión] no se pudo borrar el temporal', err),
      }),
      listPrinters: async () => {
        if (fake) return [fake.summary];
        const printers = await mainWindow?.webContents.getPrintersAsync() ?? [];
        return printers.map(({ name, description }) => ({ name, description }));
      },
    });

    const sale = new SaleService({ orders: services.orders, printer: printing, session: services.auth, audit, log, onOrdersChanged });
    const history = new HistoryService(database.db, (id) => sale.detail(id));
    const cash = new CashService({
      db: database.db, session: services.auth, orders: services.orders, printer: printing, log, onChanged: () => emit('cash.changed', null),
      onClosed: () => backup?.afterCorte(),
    });

    backup = new BackupService({
      sqlite: database.sqlite,
      db: database.db,
      session: services.auth,
      audit,
      log,
      emit: (status) => emit('backup.changed', status),
      dir: paths.backups,
      defaultFolder: paths.externalBackups,
      dataDir: paths.data,
    });

    registerIpc(buildHandlers(flags, services, () => mainWindow, printing, sale, cash, backup, history), {
      log,
      isPackaged: app.isPackaged,
      isTrustedSender: (event) =>
        mainWindow !== null && event.sender === mainWindow.webContents && event.senderFrame === event.sender.mainFrame,
      hasBranch: () => services.setupStatus().branch !== null,
      currentOperator: () => services.auth.current(),
      onDenied: (channel, permission, operator) =>
        audit({ action: 'acceso.negado', operatorId: operator?.id ?? null, data: { canal: channel, permiso: permission } }),
    });

    mainWindow = createMainWindow({
      log,
      onCrash: () => {
        // La ventana nueva lo lee al arrancar; se apaga solo para no repetir el aviso en recargas futuras.
        flags.recoveredFromCrash = true;
        setTimeout(() => { flags.recoveredFromCrash = false; }, 15_000);
      },
      onCrashLoop: () => {
        const win = mainWindow;
        if (!win) return;
        void showMessage(win, {
          type: 'error',
          title: APP_TITLE,
          message: 'La pantalla se cerró varias veces seguidas.',
          detail: 'Tus datos están guardados. Cierra la app y vuelve a abrirla. Si se repite, llama a soporte.',
          buttons: ['Cerrar la app'],
        }).then(() => app.quit());
      },
    });
    mainWindow.on('closed', () => { mainWindow = null; });
    printing.start();
    backup.scheduleDaily();
  }).catch((err: unknown) => {
    log.error('[app] no se pudo iniciar', err);
    dialog.showErrorBox(
      APP_TITLE,
      'No se pudo iniciar la app. Tus datos no se modificaron. Llama a soporte y comparte el archivo de log.',
    );
    app.exit(1);
  });
}
