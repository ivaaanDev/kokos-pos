// Prueba de impresora de Diagnóstico (C1), con una impresora que no existe: aquí solo se revisa que un fallo avise con
// showMessage, no cierre la app y deje el teclado en su lugar. Lo que sale en papel se mide a mano (docs/C1-VISITA.md).

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearPrimerAdmin, entrar, invoke, launch } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-segura-1' };
const FAKE = `Koko's "80 mm" de mentira`;

let dataDir: string;
let app: ElectronApplication;
let page: Page;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-'));
  process.env['POS_FAKE_PRINTER'] = FAKE;
  ({ app, page } = await launch(dataDir));
  // El diálogo nativo no se maneja con Playwright: se guarda lo que iba a decir.
  await app.evaluate(({ dialog }) => {
    const avisos: string[] = [];
    (globalThis as unknown as { avisos: string[] }).avisos = avisos;
    // eslint-disable-next-line no-restricted-properties -- se suplanta para la prueba, no se llama
    dialog.showMessageBox = ((...args: unknown[]) => {
      avisos.push((args.at(-1) as { detail: string }).detail);
      return Promise.resolve({ response: 0, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
  });
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
  await page.keyboard.press('Control+Shift+D');
  await expect(page.getByRole('heading', { name: 'Prueba de impresora' })).toBeVisible();
});

test.afterAll(async () => {
  delete process.env['POS_FAKE_PRINTER'];
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const avisos = () => app.evaluate(() => (globalThis as unknown as { avisos: string[] }).avisos);

for (const [index, method] of ['A (driver)', 'C (RAW)'].entries()) {
  test(`método ${method}: el fallo avisa, la app sigue y el campo acepta texto`, async () => {
    await expect(page.getByRole('radio', { name: FAKE })).toBeChecked(); // la única: ya viene elegida
    await page.getByRole('button', { name: `Probar método ${method}` }).click();
    await expect(page.getByText(new RegExp(`^Método ${method[0]}: falló en`))).toBeVisible({ timeout: 45_000 });

    const shown = await avisos();
    expect(shown).toHaveLength(index + 1);
    expect(shown.at(-1)).toBeTruthy();

    const field = page.getByLabel('Escribe aquí al cerrar el diálogo');
    await field.click();
    await page.keyboard.type('sigue viva');
    await expect(field).toHaveValue('sigue viva');
    await field.fill('');
    // No queda la ventana oculta ni el archivo temporal.
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    expect(existsSync(join(dataDir, 'impresion'))).toBe(false);
  });
}

test('main rechaza una impresora que no está instalada, y cada intento quedó en el log', async () => {
  expect(await invoke(page, 'diag.printTest', { method: 'raw', printer: 'Otra' })).toMatchObject({ ok: false, error: { code: 'NO_ENCONTRADO' } });
  const log = readFileSync(join(dataDir, 'logs', 'main.log'), 'utf8');
  expect(log).toMatch(/\[impresión\] método=driver impresora=.+ ms=\d+ resultado=falló/);
  expect(log).toMatch(/\[impresión\] método=raw impresora=.+ ms=\d+ resultado=falló/);
  expect(log).toContain('impresora="Otra"');
});
