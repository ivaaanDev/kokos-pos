// Respaldos (E5), de las e2e de Mostrador: a mano, otra carpeta, la carpeta que desaparece y quién puede.
// La carpeta se elige con POS_BACKUP_PICK: Playwright no maneja el diálogo de Windows (ese se prueba a mano).

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirAjustes, crearPrimerAdmin, entrar, esperarVenta, intentarEntrar, invoke, launch, salir } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const ANA = { name: 'Ana', temporal: 'temporal-ana', password: 'clave-de-ana' };
const CANALES = ['backup.status', 'backup.now', 'backup.pickFolder', 'backup.useDefaultFolder'];

let dataDir: string;
let backupDir: string;
let usb: string;
let app: ElectronApplication;
let page: Page;

test.describe.configure({ mode: 'serial' });

const copias = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith('respaldo-') && f.endsWith('.db')) : []);
const respaldar = () => page.getByRole('button', { name: 'Respaldar ahora' }).click();
const aviso = () => page.locator('.backup-warning');
const borrar = (dir: string) => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-'));
  backupDir = mkdtempSync(join(tmpdir(), 'pos-e2e-respaldos-'));
  usb = mkdtempSync(join(tmpdir(), 'pos-e2e-usb-'));
  ({ app, page } = await launch(dataDir, backupDir));
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
});

test.afterAll(async () => {
  await app?.close();
  for (const dir of [dataDir, backupDir, usb]) borrar(dir);
});

test('la admin respalda a mano: queda una copia en los datos y otra afuera', async () => {
  await abrirAjustes(page, 'Respaldos');
  await expect(page.getByText('Todavía no hay ninguno.')).toBeVisible();
  await expect(page.getByText(backupDir, { exact: true })).toBeVisible();
  await respaldar();
  await expect(page.getByText('Respaldo guardado.')).toBeVisible();
  await expect(page.getByText(/^A mano · \d+ KB$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Respaldar ahora' })).toBeFocused(); // el aviso no quitó el foco
  expect(copias(backupDir)).toHaveLength(1);
  expect(readdirSync(join(dataDir, 'respaldos'))).toEqual(copias(backupDir)); // la misma, y nada a medias
});

test('cambia la carpeta, y la siguiente copia cae ahí', async () => {
  await app.evaluate((_electron, folder) => { process.env['POS_BACKUP_PICK'] = folder; }, usb);
  await page.getByRole('button', { name: 'Cambiar carpeta' }).click();
  await expect(page.getByText(usb, { exact: true })).toBeVisible();
  await expect(page.getByText(backupDir, { exact: true })).toHaveCount(0);
  await respaldar();
  await expect.poll(() => copias(usb).length).toBe(1);
  expect(copias(backupDir)).toHaveLength(1);
  await expect(aviso()).toHaveCount(0);
});

test('la carpeta desaparece: no se vuelve a crear, cae en la de por omisión y lo avisa', async () => {
  borrar(usb);
  await respaldar();
  await expect(aviso()).toContainText('no está disponible');
  await expect(aviso()).toContainText(usb);
  await expect(page.getByText(backupDir, { exact: true })).toBeVisible();
  expect(existsSync(usb)).toBe(false);
  expect(copias(backupDir)).toHaveLength(2);

  await page.getByRole('button', { name: 'Usar la carpeta por omisión' }).click();
  await expect(aviso()).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Usar la carpeta por omisión' })).toHaveCount(0);
});

test('el personal no ve la pantalla ni puede llamar los canales', async () => {
  expect(await invoke(page, 'users.create', { name: ANA.name, role: 'personal', password: ANA.temporal })).toMatchObject({ ok: true });
  await page.getByRole('button', { name: 'Volver' }).click();
  await salir(page);
  await intentarEntrar(page, ANA.name, ANA.temporal);
  await expect(page.getByLabel('Contraseña actual')).toBeVisible(); // ya hay sesión
  expect(await invoke(page, 'auth.changePassword', { current: ANA.temporal, next: ANA.password })).toMatchObject({ ok: true });
  await esperarVenta(page, ANA.name);
  await expect(page.getByRole('button', { name: 'Ajustes' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Respaldos' })).toHaveCount(0);
  for (const canal of CANALES) expect(await invoke(page, canal), canal).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
  expect(copias(backupDir)).toHaveLength(2);
});

test('al reabrir el mismo día no hace otro automático', async () => {
  await app.close();
  ({ app, page } = await launch(dataDir, backupDir));
  await entrar(page, ADMIN.name, ADMIN.password);
  await abrirAjustes(page, 'Respaldos');
  await expect(page.getByText(/^A mano · /)).toBeVisible();
  expect(copias(backupDir)).toHaveLength(2);
});
