// La ventana se cae y la app la recupera sola. Va en su propio archivo, con su app y su base: si falla, no cancela
// las pruebas de `caja.spec.ts`.
//
// Cuidado al tocarla (ver docs/TRAMPAS.md de Mostrador): desde que se provoca la caída ya no se puede usar `page`.
//   - Si Playwright tiene una orden pendiente en la ventana que se cae, lanza «Target crashed» fuera de la prueba.
//   - Un `executeJavaScript` mandado a la ventana que se está cayendo no responde nunca.
// Por eso todo se hace desde main y se espera a que main avise que la ventana nueva terminó de cargar.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearPrimerAdmin, entrar, launch, invoke } from './helpers';

// La traza captura la ventana en segundo plano, o sea, órdenes pendientes justo cuando se cae.
test.use({ trace: 'off' });

let dataDir: string;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-caida-'));
  ({ app, page } = await launch(dataDir));
});

test.afterAll(async () => {
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** Lo que se ve en la ventana, leído desde main. Solo se llama cuando no se está cayendo ni recargando. */
const screenText = () => app.evaluate(async ({ BrowserWindow }) => {
  const wc = BrowserWindow.getAllWindows()[0]!.webContents;
  return (await wc.executeJavaScript('document.body.innerText')) as string;
});

test('si la ventana se cae, se recarga sola, lo avisa y la sesión sigue', async () => {
  await expect(page.getByRole('heading', { name: "Koko's POS" })).toBeVisible();
  // Diagnóstico pide `config.admin` (A3): se crea el admin y se entra.
  await crearPrimerAdmin(page, 'Ivan', 'clave-de-ivan');
  await entrar(page, 'Ivan', 'clave-de-ivan');

  // Un pedido guardado y otro a medias (E1a): el de a medias vive en main y vuelve con la ventana nueva.
  const category = (await invoke(page, 'catalog.saveCategory', { name: 'Bebidas', emoji: '🥤' })) as { data: { id: string } };
  expect(await invoke(page, 'catalog.saveProduct', {
    categoryId: category.data.id, name: 'Refresco 2 L', priceCents: 5000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
  })).toMatchObject({ ok: true });
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('button', { name: 'Venta', exact: true }).click();
  const refresco = page.getByRole('region', { name: 'Productos' }).getByRole('button', { name: /Refresco/ });
  await refresco.click();
  await page.getByRole('button', { name: 'Guardar comanda' }).click();
  await expect(page.getByText(/Pedido 1 guardado\./)).toBeVisible();
  await refresco.click();
  await refresco.click();
  await expect(page.getByRole('button', { name: 'Cobrar $100.00' })).toBeVisible();

  // Y el guardado, a medio editar (E2b): también vuelve, sin tocar el de a medias.
  await page.getByRole('button', { name: 'Comandas' }).click();
  await page.getByRole('region', { name: 'Pedidos abiertos' }).getByRole('button', { name: /Pedido 1/ }).click();
  await page.getByRole('button', { name: 'Editar' }).click();
  await refresco.click();
  await refresco.click();
  await expect(page.getByRole('button', { name: 'Cobrar $150.00' })).toBeVisible();

  await page.keyboard.press('Control+Shift+D');
  await expect(page.getByRole('button', { name: 'Forzar caída de la ventana' })).toBeVisible();

  // A partir de aquí no se usa `page`. Main anota la caída y la carga de la ventana nueva, y presiona el botón.
  const oldPid = await app.evaluate(({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0]!.webContents;
    const state: { reason: string | null; reloaded: boolean } = { reason: null, reloaded: false };
    (globalThis as unknown as { recovery: typeof state }).recovery = state;
    wc.once('render-process-gone', (_event, details) => {
      state.reason = details.reason;
      wc.once('did-finish-load', () => { state.reloaded = true; });
    });
    const pid = wc.getOSProcessId();
    // Sin esperar la respuesta: la ventana que contestaría está por caerse.
    void wc.executeJavaScript(
      `void [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Forzar caída de la ventana').click()`,
    );
    return pid;
  });

  // En Linux la caída tarda más de un segundo (el sistema guarda el volcado de memoria).
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { recovery: unknown }).recovery), { timeout: 30_000 })
    .toEqual({ reason: 'crashed', reloaded: true });

  // La ventana nueva ya cargó; falta que pinte el aviso.
  await expect.poll(screenText, { timeout: 20_000 }).toContain('La pantalla se cerró y se recuperó sola.');
  expect(await screenText()).toContain("Koko's POS");
  // La sesión vive en main: la ventana nueva sigue con el mismo usuario, sin pedir la contraseña.
  await expect.poll(screenText, { timeout: 20_000 }).toMatch(/Ivan[\s\S]*Pedido 1/);
  await expect.poll(screenText).toContain('Cobrar $150.00');
  await expect.poll(screenText).toContain('Agregado, sin mandar a cocina');
  const kept = await app.evaluate(async ({ BrowserWindow }) =>
    (await BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(`window.pos.invoke('sale.get')`)) as unknown);
  expect(kept).toMatchObject({ ok: true, data: { draft: { items: [{ quantity: 2 }] }, edit: { order: { items: [{ quantity: 1 }, { quantity: 2 }] } } } });
  await expect.poll(screenText).toContain('Último pedido guardado: 1.');
  const newPid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getOSProcessId());
  expect(newPid).not.toBe(oldPid); // es otro proceso de ventana, no la pantalla de antes
  expect(app.windows()).toHaveLength(1);
});
