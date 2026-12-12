// Ayudas compartidas por las e2e de la caja: abrir la app con su propia carpeta de datos, teclas del sistema,
// configuración inicial e inicio de sesión. Salen de caja.spec.ts y de las e2e de Mostrador (B1).

import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { resolve } from 'node:path';

export const APP_DIR = resolve(__dirname, '../apps/desktop');
// En contenedores Linux que corren como root, Chromium exige --no-sandbox. En Windows no aplica.
export const EXTRA_ARGS = process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : [];

export interface Launched {
  readonly app: ElectronApplication;
  readonly page: Page;
}

export async function launch(dataDir: string): Promise<Launched> {
  const app = await electron.launch({
    args: [...EXTRA_ARGS, APP_DIR],
    env: { ...process.env, POS_DATA_DIR: dataDir, POS_NO_MAXIMIZE: '1', ELECTRON_RENDERER_URL: '' },
  });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

/** Pulsa una tecla como el sistema operativo: por main, pasando por before-input-event (el teclado de Playwright no). */
export async function osKey(app: ElectronApplication, keyCode: string, modifiers: string[] = []): Promise<void> {
  await app.evaluate(({ BrowserWindow }, args) => {
    const wc = BrowserWindow.getAllWindows()[0]?.webContents;
    if (!wc) return;
    const mods = args.modifiers as Array<'control' | 'shift'>;
    wc.sendInputEvent({ type: 'keyDown', keyCode: args.keyCode, modifiers: mods });
    wc.sendInputEvent({ type: 'keyUp', keyCode: args.keyCode, modifiers: mods });
  }, { keyCode, modifiers });
}

/** Llama a un canal desde la ventana, como lo haría una pantalla (o alguien que la manipula). */
export const invoke = (page: Page, channel: string, input?: unknown): Promise<unknown> =>
  page.evaluate(
    ([c, i]) => (window as unknown as { pos: { invoke: (c: string, i?: unknown) => Promise<unknown> } }).pos.invoke(c as string, i),
    [channel, input] as const,
  );

/** Con la base vacía: crea el primer admin y espera la pantalla de inicio de sesión. */
export async function crearPrimerAdmin(page: Page, name: string, password: string): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Crea el primer administrador' })).toBeVisible();
  await page.getByLabel('Tu nombre').fill(name);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByLabel('Repite la contraseña').fill(password);
  await page.getByRole('button', { name: 'Crear administrador' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
}

/** Desde la pantalla «Entrar»: toca el nombre (si hay que elegir) y escribe la contraseña. No espera el resultado. */
export async function intentarEntrar(page: Page, name: string, password: string): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  const hola = page.getByText(`Hola, ${name}. Escribe tu contraseña.`);
  if (!(await hola.isVisible())) {
    if (await page.getByRole('button', { name: 'Cambiar de usuario' }).isVisible()) {
      await page.getByRole('button', { name: 'Cambiar de usuario' }).click();
    }
    await page.getByRole('button', { name: new RegExp(`^${name}\\b`) }).click();
  }
  await expect(hola).toBeVisible();
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

/** Entra y espera la pantalla de inicio. */
export async function entrar(page: Page, name: string, password: string): Promise<void> {
  await intentarEntrar(page, name, password);
  await expect(page.getByRole('heading', { name: `Hola, ${name}` })).toBeVisible();
}

export async function salir(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
}
