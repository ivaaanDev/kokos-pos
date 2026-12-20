// Ayudas compartidas por las e2e de la caja: abrir la app con su propia carpeta de datos, teclas del sistema,
// configuración inicial e inicio de sesión. Salen de caja.spec.ts y de las e2e de Mostrador (B1).

import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

export const APP_DIR = resolve(__dirname, '../apps/desktop');
// En contenedores Linux que corren como root, Chromium exige --no-sandbox. En Windows no aplica.
export const EXTRA_ARGS = process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : [];

export interface Launched {
  readonly app: ElectronApplication;
  readonly page: Page;
}

/** Los respaldos externos van dentro de `dataDir` si no se dice otra cosa: así se borran con ella y no quedan sueltos. */
export async function launch(dataDir: string, backupDir = join(dataDir, 'respaldos-externos')): Promise<Launched> {
  const app = await electron.launch({
    args: [...EXTRA_ARGS, APP_DIR],
    env: { ...process.env, POS_DATA_DIR: dataDir, POS_BACKUP_DIR: backupDir, POS_NO_MAXIMIZE: '1', ELECTRON_RENDERER_URL: '' },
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

/** true si el proceso existe. `kill(pid, 0)` no manda señal: solo pregunta (también en Windows). */
const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'; // existe, pero es de otro usuario
  }
};

/**
 * Mata la app de golpe, como un apagón: muere todo el árbol (main, ventana, GPU, utilitarios), sin cerrar nada.
 * En Windows, matar solo main deja vivos a los hijos: retienen el candado de instancia única y archivos de la
 * carpeta de datos, y la app nueva sale sin abrir ventana. Por eso ahí se usa `taskkill /T /F`.
 * Regresa cuando ya no queda vivo ningún proceso del árbol (sondeo con tiempo límite).
 */
export async function matarArbol(app: ElectronApplication): Promise<void> {
  const proc = app.process();
  const mainPid = proc.pid;
  if (mainPid === undefined) throw new Error('El proceso de la app no tiene PID.');
  // Todos los procesos de Electron de esta app, leídos antes de matar a main.
  const pids = [...new Set([mainPid, ...(await app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => m.pid)))])];

  const exited = new Promise<void>((resolveExit) => {
    if (proc.exitCode !== null || proc.signalCode !== null) resolveExit();
    else proc.once('exit', () => resolveExit());
  });
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(mainPid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } catch {
      // taskkill sale con error si algún hijo ya había muerto. Lo que cuenta es el sondeo de abajo.
    }
  } else {
    proc.kill('SIGKILL');
  }
  await exited;

  await expect
    .poll(() => pids.filter(isAlive), { timeout: 20_000, message: 'procesos de la app que siguen vivos' })
    .toEqual([]);
}

/** Llama a un canal desde la ventana, como lo haría una pantalla (o alguien que la manipula). */
export const invoke = (page: Page, channel: string, input?: unknown): Promise<unknown> =>
  page.evaluate(
    ([c, i]) => (window as unknown as { pos: { invoke: (c: string, i?: unknown) => Promise<unknown> } }).pos.invoke(c as string, i),
    [channel, input] as const,
  );

export const SUCURSAL = 'Centro';

/** En una caja sin sucursal: escribe su nombre y espera el siguiente paso. */
export async function crearSucursal(page: Page, name = SUCURSAL): Promise<void> {
  const pregunta = page.getByRole('heading', { name: '¿De qué sucursal es esta caja?' });
  await expect(pregunta).toBeVisible();
  await page.getByLabel('Nombre de la sucursal').fill(name);
  await page.getByRole('button', { name: 'Guardar sucursal' }).click();
  await expect(pregunta).toHaveCount(0);
}

/** Con la base vacía: crea la sucursal (si falta) y el primer admin, y espera la pantalla de inicio de sesión. */
export async function crearPrimerAdmin(page: Page, name: string, password: string): Promise<void> {
  const sucursal = page.getByRole('heading', { name: '¿De qué sucursal es esta caja?' });
  const admin = page.getByRole('heading', { name: 'Crea el primer administrador' });
  await expect(sucursal.or(admin)).toBeVisible();
  if (await sucursal.isVisible()) await crearSucursal(page);
  await expect(admin).toBeVisible();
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
  const nombre = page.getByRole('button', { name: new RegExp(`^${name}\\b`) });
  const cambiar = page.getByRole('button', { name: 'Cambiar de usuario' });
  // La lista tarda un momento, y con un solo usuario la caja lo elige sola: se espera a ver cuál de los casos es.
  await expect(hola.or(nombre).or(cambiar).first()).toBeVisible();
  if (!(await hola.isVisible())) {
    if (await cambiar.isVisible()) await cambiar.click();
    await nombre.click();
  }
  await expect(hola).toBeVisible();
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

/** Ya con sesión: Venta abierta y el nombre de quien entró en la barra lateral. */
export async function esperarVenta(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('button', { name: `Usuario: ${name}` })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pedido', exact: true })).toBeVisible();
}

/** Entra y espera la pantalla principal. */
export async function entrar(page: Page, name: string, password: string): Promise<void> {
  await intentarEntrar(page, name, password);
  await esperarVenta(page, name);
}

/** Abre la caja sin pasar por la pantalla, para las pruebas que cobran. Antes de elegir impresora no manda nada al cajón. */
export async function abrirCaja(page: Page, openingCents = 100_000): Promise<void> {
  expect(await invoke(page, 'cash.open', { id: crypto.randomUUID(), openingCents })).toMatchObject({ ok: true });
}

/** Una pantalla de Ajustes: «Usuarios», «Impresora y diagnóstico» o «Respaldos». */
export async function abrirAjustes(page: Page, pantalla: string): Promise<void> {
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('button', { name: pantalla }).click();
}

export async function salir(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Usuario: / }).click();
  await page.getByRole('menuitem', { name: 'Cambiar usuario' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
}
