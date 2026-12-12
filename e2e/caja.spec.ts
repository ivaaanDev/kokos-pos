// E2e de humo de la caja base (A2). Cada prueba corresponde a un problema de la v2 que no debe repetirse
// o a una regla del sistema. El foco tras un diálogo nativo se prueba a mano en Windows (Diagnóstico, Ctrl+Shift+D).

import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const APP_DIR = resolve(__dirname, '../apps/desktop');
// En contenedores Linux que corren como root, Chromium exige --no-sandbox. En Windows no aplica.
const EXTRA_ARGS = process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : [];

let dataDir: string;
let app: ElectronApplication;
let page: Page;

const launch = async () => {
  app = await electron.launch({
    args: [...EXTRA_ARGS, APP_DIR],
    env: { ...process.env, POS_DATA_DIR: dataDir, POS_NO_MAXIMIZE: '1', ELECTRON_RENDERER_URL: '' },
  });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
};

/** Pulsa una tecla como el sistema operativo: por main, pasando por before-input-event (el teclado de Playwright no). */
const osKey = async (keyCode: string, modifiers: string[] = []) => {
  await app.evaluate(({ BrowserWindow }, args) => {
    const wc = BrowserWindow.getAllWindows()[0]?.webContents;
    if (!wc) return;
    const mods = args.modifiers as Array<'control' | 'shift'>;
    wc.sendInputEvent({ type: 'keyDown', keyCode: args.keyCode, modifiers: mods });
    wc.sendInputEvent({ type: 'keyUp', keyCode: args.keyCode, modifiers: mods });
  }, { keyCode, modifiers });
};

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-'));
  await launch();
});

test.afterAll(async () => {
  await app?.close();
  // Con la app ya cerrada; los reintentos son solo red de seguridad para Windows (antivirus, indexador).
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('abre la app con su nombre y su versión', async () => {
  await expect(page.getByRole('heading', { name: "Koko's POS" })).toBeVisible();
  await expect(page.getByText(/^Versión \d+\.\d+\.\d+$/)).toBeVisible();
  expect(await page.title()).toBe("Koko's POS");
});

test('la ventana no tiene Node y solo habla por canales permitidos', async () => {
  const result = await page.evaluate(async () => {
    const w = window as unknown as {
      require?: unknown;
      process?: unknown;
      pos: { invoke: (channel: string, input?: unknown) => Promise<unknown> };
    };
    const invalid = await w.pos.invoke('app.info', { cualquier: 'cosa' });
    let blocked = false;
    try {
      await w.pos.invoke('fs.readFile');
    } catch {
      blocked = true;
    }
    return { require: typeof w.require, process: typeof w.process, invalid, blocked };
  });
  expect(result.require).toBe('undefined');
  expect(result.process).toBe('undefined');
  expect(result.invalid).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
  expect(result.blocked).toBe(true);
});

test('Ctrl+R y Ctrl+Shift+R no recargan, y F5 no recarga y llega como atajo', async () => {
  await page.evaluate(() => {
    const w = window as unknown as {
      marca: number;
      atajos: string[];
      pos: { on: (event: string, fn: (payload: { key: string }) => void) => () => void };
    };
    w.marca = 42;
    w.atajos = [];
    w.pos.on('shortcut', ({ key }) => w.atajos.push(key));
  });
  await osKey('R', ['control']);
  await osKey('R', ['control', 'shift']);
  await osKey('F5');
  await expect.poll(() => page.evaluate(() => (window as unknown as { atajos: string[] }).atajos)).toEqual(['F5']);
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window as unknown as { marca?: number }).marca)).toBe(42);
});

test('una segunda instancia no abre otra ventana', async () => {
  const electronPath = app.process().spawnfile;
  const second = spawn(electronPath, [...EXTRA_ARGS, APP_DIR], {
    env: { ...process.env, POS_DATA_DIR: dataDir, ELECTRON_RENDERER_URL: '' },
    stdio: 'ignore',
  });
  const code = await new Promise<number | null>((resolveExit) => {
    const timer = setTimeout(() => { second.kill(); resolveExit(-1); }, 15_000);
    second.on('exit', (c) => { clearTimeout(timer); resolveExit(c); });
  });
  expect(code).toBe(0);
  expect(app.windows()).toHaveLength(1);
});
