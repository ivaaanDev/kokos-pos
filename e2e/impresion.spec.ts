// La impresora de la caja (C2), con una que no existe: elegirla, imprimir, que se atore, cancelar y que se componga sola.
// Se maneja con un archivo de la carpeta de datos (devices/fake-printer.ts). La cola de Windows real se prueba en
// raw-print.test.ts (CI) y el papel, a mano (docs/C2-VISITA.md).

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearPrimerAdmin, entrar, invoke, launch } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-segura-1' };
const FAKE = `Koko's "80 mm" de mentira`;

let dataDir: string;
let app: ElectronApplication;
let page: Page;

test.describe.configure({ mode: 'serial' });

const impresora = (estado: 'lista' | 'atorada') => writeFileSync(join(dataDir, 'impresora-simulada.txt'), estado);
const abrirDiagnostico = async () => {
  await page.keyboard.press('Control+Shift+D');
  await expect(page.getByRole('heading', { name: 'Impresora de esta caja' })).toBeVisible();
};
const ejemplo = () => page.getByRole('button', { name: 'Imprimir pedido de ejemplo' }).click();
const atorada = () => page.getByText('La impresora no respondió', { exact: true });

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-'));
  process.env['POS_FAKE_PRINTER'] = FAKE;
  ({ app, page } = await launch(dataDir));
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
});

test.afterAll(async () => {
  delete process.env['POS_FAKE_PRINTER'];
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('se elige en Diagnóstico y el estado cambia en la barra', async () => {
  await expect(page.getByText('Impresora sin elegir')).toBeVisible();
  await abrirDiagnostico();
  await expect(page.getByRole('radio', { name: FAKE })).toBeChecked(); // la única: ya viene marcada
  await expect(page.getByRole('button', { name: 'Imprimir pedido de ejemplo' })).toBeDisabled();
  await page.getByRole('button', { name: 'Guardar impresora' }).click();
  await expect(page.getByText('Impresora conectada')).toBeVisible();
  expect(await invoke(page, 'printer.select', { printer: 'Otra' })).toMatchObject({ ok: false, error: { code: 'NO_ENCONTRADO' } });
});

test('el pedido de ejemplo se imprime y no se guarda', async () => {
  await ejemplo();
  await expect(page.getByText(/^Windows lo entregó a la impresora\./)).toBeVisible();
  await expect(atorada()).toHaveCount(0);
});

test('atorada: avisa sin quitar el foco, y cancelar dice qué no salió', async () => {
  impresora('atorada');
  const field = page.getByLabel('Escribe aquí al cerrar el diálogo');
  await field.focus();
  // Desde main, como lo hará una venta: nadie toca un botón.
  const sent = invoke(page, 'diag.printSample');
  await page.keyboard.type('sigo ');
  await expect(atorada()).toBeVisible();
  await page.keyboard.type('escribiendo');
  await expect(field).toHaveValue('sigo escribiendo');
  await expect(field).toBeFocused();
  expect(await sent).toMatchObject({ ok: true, data: { result: 'stuck' } });
  await expect(page.getByText('Impresora desconectada · Apagada o desconectada')).toBeVisible();

  await ejemplo(); // este espera en la caja
  await expect(page.getByText(/En espera: Prueba 3 \(ticket y cocina\)\./)).toBeVisible();

  await page.getByRole('button', { name: 'Cancelar impresión' }).click();
  await expect(page.getByText('Se canceló. No salió: Prueba 2 (ticket y cocina), Prueba 3 (ticket y cocina).')).toBeVisible();
  await expect(atorada()).toHaveCount(0);
  await page.getByRole('button', { name: 'Cerrar aviso' }).click();
  await expect(page.getByText(/^Se canceló\. No salió/)).toHaveCount(0);
});

test('si se compone sola, el aviso se quita sin tocar nada', async () => {
  await ejemplo();
  await expect(atorada()).toBeVisible();
  impresora('lista');
  await expect(atorada()).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText('Impresora conectada')).toBeVisible();
});

test('la elección sigue al reabrir, y cada intento quedó en el log', async () => {
  await app.close();
  ({ app, page } = await launch(dataDir));
  await entrar(page, ADMIN.name, ADMIN.password);
  await expect(page.getByText('Impresora conectada')).toBeVisible();
  const log = readFileSync(join(dataDir, 'logs', 'main.log'), 'utf8');
  expect(log).toMatch(/\[impresión\] Prueba 1 \(ticket y cocina\) resultado=printed/);
  expect(log).toMatch(/\[impresión\] Prueba 2 \(ticket y cocina\) resultado=stuck/);
  expect(log).toMatch(/\[impresión\] cancelar: Prueba 2 .+ resultado=borrados 1/);
});
