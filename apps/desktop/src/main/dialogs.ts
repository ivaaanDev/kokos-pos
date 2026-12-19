// Único lugar donde se permite un diálogo nativo. ESLint prohíbe dialog.showMessageBox en otros archivos.
// En Windows, al cerrar un diálogo nativo la ventana puede quedar sin foco de teclado aunque se vea
// al frente (campos que se seleccionan en gris y no aceptan escritura). Aquí se devuelve el foco siempre.

import { app, dialog, type BrowserWindow, type MessageBoxOptions, type MessageBoxReturnValue, type OpenDialogOptions } from 'electron';

export function restoreFocus(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.focus();
  win.webContents.focus();
}

/** Sin ventana (arranque fallido) el aviso sale suelto y no hay foco que devolver. */
export async function showMessage(win: BrowserWindow | null, options: MessageBoxOptions): Promise<MessageBoxReturnValue> {
  if (!win) {
    // eslint-disable-next-line no-restricted-properties -- este es el envoltorio permitido
    return dialog.showMessageBox(options);
  }
  try {
    // eslint-disable-next-line no-restricted-properties -- este es el envoltorio permitido
    return await dialog.showMessageBox(win, options);
  } finally {
    restoreFocus(win);
  }
}

/** Diálogo nativo para elegir una carpeta. Devuelve la ruta, o null si se cancela. Regresa el foco siempre. */
export async function showOpenFolder(win: BrowserWindow | null, title: string): Promise<string | null> {
  const forced = forcedFolder(app.isPackaged, process.env);
  if (forced !== null) return forced;
  const options: OpenDialogOptions = { title, properties: ['openDirectory', 'createDirectory'] };
  try {
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return picked.canceled ? null : picked.filePaths[0] ?? null;
  } finally {
    if (win) restoreFocus(win);
  }
}

/** POS_BACKUP_PICK salta el diálogo en las e2e (con POS_DATA_DIR). En la app instalada se ignora siempre. */
export function forcedFolder(isPackaged: boolean, env: NodeJS.ProcessEnv): string | null {
  if (isPackaged || !env['POS_DATA_DIR']) return null;
  return env['POS_BACKUP_PICK'] || null;
}
