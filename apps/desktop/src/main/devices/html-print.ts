// Método A de la prueba de impresión: HTML por el driver de Windows, con webContents.print silencioso en una ventana
// oculta. El corte y el cajón dependen de cómo esté configurado el driver.

import { BrowserWindow } from 'electron';
import { PrintError } from './print-error';

export const HTML_TIMEOUT_MS = 30_000;
const PAPER_WIDTH_MM = 80;
const MM_PER_CSS_PX = 25.4 / 96;

/** `owner`: si se cierra la ventana de la caja, la oculta se va con ella y no deja la app viva. */
export async function printHtml(printer: string, html: string, owner: BrowserWindow | null, timeoutMs = HTML_TIMEOUT_MS): Promise<void> {
  const win = new BrowserWindow({
    show: false, // nunca se muestra ni toma el foco (ADR-004)
    focusable: false,
    skipTaskbar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const destroy = () => { if (!win.isDestroyed()) win.destroy(); };
  owner?.once('closed', destroy);

  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new PrintError('tiempo', `El driver no respondió en ${timeoutMs / 1000} segundos. El ticket puede salir tarde: revisa la cola antes de repetir.`)),
      timeoutMs,
    );
  });
  try {
    await Promise.race([send(win, printer, html), timeout]);
  } finally {
    clearTimeout(timer);
    owner?.removeListener('closed', destroy);
    destroy();
  }
}

async function send(win: BrowserWindow, printer: string, html: string): Promise<void> {
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  // Todas las páginas de un trabajo miden lo mismo: manda la parte más alta.
  const tallestPx = await win.webContents.executeJavaScript(
    'Math.max(...[...document.querySelectorAll("section")].map((s) => s.getBoundingClientRect().height))',
  ) as number;
  const heightMm = Math.ceil(tallestPx * MM_PER_CSS_PX) + 2;
  await new Promise<void>((resolve, reject) => {
    win.webContents.print({
      silent: true,
      deviceName: printer,
      color: false,
      margins: { marginType: 'none' },
      pageSize: { width: PAPER_WIDTH_MM * 1000, height: heightMm * 1000 }, // micras
    }, (success, reason) => {
      if (success) resolve();
      else reject(new PrintError(`driver ${reason}`, `El driver no aceptó el ticket (${reason || 'sin detalle'}).`));
    });
  });
}
