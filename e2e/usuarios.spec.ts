// E2e de la A3: configuración inicial, sesión, permisos, alta de personal, bloqueo y último admin.
// Van en serie sobre una sola carpeta de datos: cada prueba parte de lo que dejó la anterior.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirAjustes, crearPrimerAdmin, crearSucursal, entrar, esperarVenta, intentarEntrar, invoke, launch, salir, SUCURSAL } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const ANA = { name: 'Ana', temporal: 'temporal-ana', password: 'clave-de-ana' };

let dataDir: string;
let app: ElectronApplication;
let page: Page;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-usuarios-'));
  ({ app, page } = await launch(dataDir));
});

test.afterAll(async () => {
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const diagnostico = () => page.getByRole('heading', { name: 'Diagnóstico' });
const fila = (name: string) => page.getByRole('listitem', { name });

test('la caja vacía pide primero su sucursal; mientras no la tenga, main no atiende nada más', async () => {
  await expect(page.getByRole('heading', { name: "Koko's POS" })).toBeVisible();
  await expect(page.getByRole('heading', { name: '¿De qué sucursal es esta caja?' })).toBeVisible();
  const sinSucursal = { ok: false, error: { code: 'CONFLICTO', message: 'La caja no tiene sucursal.' } };
  expect(await invoke(page, 'users.list')).toEqual(sinSucursal);
  expect(await invoke(page, 'auth.operators')).toEqual(sinSucursal);
  expect(await invoke(page, 'setup.createFirstAdmin', { name: 'Otro', password: 'otra-clave-1' })).toEqual(sinSucursal);

  await page.getByRole('button', { name: 'Guardar sucursal' }).click();
  await expect(page.getByRole('alert')).toHaveText('El nombre de la sucursal es de 2 a 40 caracteres.');
  await crearSucursal(page);
  // Ya tiene: otra se rechaza.
  expect(await invoke(page, 'setup.createBranch', { name: 'Norte' })).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });

  // A medias: al reabrir sigue en el paso que falta.
  await app.close();
  ({ app, page } = await launch(dataDir));
  await expect(page.getByRole('heading', { name: 'Crea el primer administrador' })).toBeVisible();
  expect(await invoke(page, 'setup.status')).toMatchObject({ ok: true, data: { needsFirstAdmin: true, branch: { name: SUCURSAL } } });
});

test('con sucursal, la caja pide el primer admin, y al reabrirla ya no', async () => {
  // Sin sesión, nada que pida sesión responde.
  expect(await invoke(page, 'users.list')).toMatchObject({ ok: false, error: { code: 'SIN_SESION' } });

  await expect(page.getByRole('heading', { name: 'Crea el primer administrador' })).toBeVisible();
  await page.getByLabel('Contraseña', { exact: true }).fill('corta');
  await expect(page.getByText('Mínimo 8 caracteres.')).toBeVisible();
  // Main tampoco acepta una de 7, aunque la ventana la mande.
  expect(await invoke(page, 'setup.createFirstAdmin', { name: 'X', password: '1234567' })).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });

  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  // Ya hay usuarios: otro «primer admin» se rechaza.
  expect(await invoke(page, 'setup.createFirstAdmin', { name: 'Otro', password: 'otra-clave-1' }))
    .toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });

  await app.close();
  ({ app, page } = await launch(dataDir));
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Crea el primer administrador' })).toHaveCount(0);
});

test('inicio de sesión: la contraseña incorrecta dice cuántos intentos quedan; la correcta entra', async () => {
  await intentarEntrar(page, ADMIN.name, 'equivocada');
  await expect(page.getByRole('alert')).toHaveText('Contraseña incorrecta. Te quedan 4 intentos.');
  await entrar(page, ADMIN.name, ADMIN.password);
  expect(await invoke(page, 'auth.current')).toMatchObject({ ok: true, data: { name: ADMIN.name, role: 'admin' } });
  await expect(page.getByText(`Sucursal ${SUCURSAL}`)).toBeVisible();
});

test('el admin abre Diagnóstico con Ctrl+Shift+D', async () => {
  await page.keyboard.press('Control+Shift+D');
  await expect(diagnostico()).toBeVisible();
  expect(await invoke(page, 'auth.current')).toMatchObject({ ok: true, data: { name: ADMIN.name, role: 'admin' } });
  await page.keyboard.press('Control+Shift+D');
  await expect(diagnostico()).toHaveCount(0);
});

test('alta de un personal con permisos: los solo-admin no se ofrecen ni se aceptan, y debe cambiar su contraseña', async () => {
  await abrirAjustes(page, 'Usuarios');
  await page.getByRole('button', { name: 'Nuevo usuario' }).click();
  await page.getByLabel('Nombre').fill(ANA.name);
  await page.getByLabel('Contraseña temporal').fill(ANA.temporal);

  // Los de un personal nuevo vienen marcados; los demás, no. Usuarios y configuración ni aparecen.
  await expect(page.getByRole('radio', { name: 'Personal' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Cobrar', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Tomar órdenes en la caja o el monitor' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Cancelar una venta ya cobrada' })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Usuarios y permisos' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /Diagnóstico/ })).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Cerrar el corte con el efectivo contado' }).check();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(`Se guardó a ${ANA.name}.`);
  await expect(fila(ANA.name)).toContainText('Personal');
  await expect(fila(ANA.name)).toContainText('Contraseña temporal');

  const list = (await invoke(page, 'users.list')) as { ok: true; data: Array<{ id: string; name: string; permissions: string[] }> };
  const ana = list.data.find((u) => u.name === ANA.name)!;
  expect(ana.permissions).toContain('caja.corte');
  expect(ana.permissions).toContain('venta.cobrar');
  expect(ana.permissions).not.toContain('venta.cancelar');
  // Aunque la ventana lo mande, main no le da a un personal un permiso solo de admin.
  expect(await invoke(page, 'users.update', { id: ana.id, permissions: ['venta.cobrar', 'config.admin'] }))
    .toMatchObject({ ok: false, error: { code: 'VALIDACION', message: 'Ese permiso es solo para administradores.' } });
  expect(await invoke(page, 'users.create', { name: 'Beto', role: 'personal', password: 'clave-de-beto', permissions: ['usuarios.admin'] }))
    .toMatchObject({ ok: false, error: { code: 'VALIDACION' } });

  await page.getByRole('button', { name: 'Volver' }).click();
  await salir(page);

  // Ana entra con la temporal: main solo le deja cambiar la contraseña.
  await intentarEntrar(page, ANA.name, ANA.temporal);
  await expect(page.getByRole('heading', { name: 'Elige tu contraseña nueva' })).toBeVisible();
  expect(await invoke(page, 'users.list')).toMatchObject({ ok: false, error: { code: 'DEBE_CAMBIAR_CONTRASENA' } });
  expect(await invoke(page, 'diag.nativeDialog')).toMatchObject({ ok: false, error: { code: 'DEBE_CAMBIAR_CONTRASENA' } });

  await page.getByLabel('Contraseña actual').fill(ANA.temporal);
  await page.getByLabel('Contraseña nueva', { exact: true }).fill('corta');
  await expect(page.getByText('Mínimo 8 caracteres.')).toBeVisible();
  await page.getByLabel('Contraseña nueva', { exact: true }).fill(ANA.password);
  await page.getByLabel('Repite la contraseña nueva').fill(ANA.password);
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await esperarVenta(page, ANA.name);
  expect(await invoke(page, 'auth.current')).toMatchObject({ ok: true, data: { name: ANA.name, role: 'personal' } });
  await expect(page.getByRole('button', { name: 'Ajustes' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Usuarios' })).toHaveCount(0);
});

test('un personal sin config.admin no abre Diagnóstico ni llama a sus canales', async () => {
  await page.keyboard.press('Control+Shift+D');
  await page.waitForTimeout(300);
  await expect(diagnostico()).toHaveCount(0);
  expect(await invoke(page, 'diag.nativeDialog')).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
  for (const channel of ['diag.printSample', 'diag.printerFlags', 'printer.list']) {
    expect(await invoke(page, channel), channel).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
  }
  expect(await invoke(page, 'printer.select', { printer: 'POS80' })).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
  // Ver el estado y cancelar lo atorado sí: le toca a quien está cobrando.
  expect(await invoke(page, 'printer.status')).toMatchObject({ ok: true, data: { state: 'unconfigured' } });
  expect(await invoke(page, 'printer.cancelPending')).toMatchObject({ ok: true });
  expect(await invoke(page, 'users.list')).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
  await salir(page);
});

test('cinco contraseñas incorrectas bloquean; la correcta tampoco entra; el admin desbloquea y entonces sí', async () => {
  for (let left = 4; left >= 1; left--) {
    await intentarEntrar(page, ANA.name, 'equivocada');
    await expect(page.getByRole('alert')).toHaveText(`Contraseña incorrecta. Te quedan ${left} ${left === 1 ? 'intento' : 'intentos'}.`);
  }
  await intentarEntrar(page, ANA.name, 'equivocada');
  await expect(page.getByRole('alert')).toHaveText('Usuario bloqueado por 5 minutos. Pide al administrador que lo desbloquee.');
  await intentarEntrar(page, ANA.name, ANA.password);
  await expect(page.getByRole('alert')).toContainText('Usuario bloqueado. Intenta en 5 minutos');

  await entrar(page, ADMIN.name, ADMIN.password);
  await abrirAjustes(page, 'Usuarios');
  await expect(fila(ANA.name)).toContainText('Bloqueado hasta las');
  await fila(ANA.name).getByRole('button', { name: 'Desbloquear' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(`${ANA.name} ya puede entrar.`);
  await expect(fila(ANA.name)).not.toContainText('Bloqueado');
  await page.getByRole('button', { name: 'Volver' }).click();
  await salir(page);

  await entrar(page, ANA.name, ANA.password);
  await salir(page);
});

test('el único admin no puede desactivarse ni quitarse el rol de admin', async () => {
  await entrar(page, ADMIN.name, ADMIN.password);
  await abrirAjustes(page, 'Usuarios');
  await expect(fila(ADMIN.name).getByRole('button', { name: 'Desactivar' })).toHaveCount(0);
  await expect(fila(ANA.name).getByRole('button', { name: 'Desactivar' })).toBeVisible();

  await fila(ADMIN.name).getByRole('button', { name: 'Editar' }).click();
  await expect(page.getByRole('radio', { name: 'Personal' })).toBeDisabled();
  await expect(page.getByText('No puedes cambiar tu propio rol.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();

  // Aunque la ventana lo mande, main lo rechaza.
  const me = (await invoke(page, 'auth.current')) as { ok: true; data: { id: string } };
  expect(await invoke(page, 'users.setActive', { id: me.data.id, active: false }))
    .toMatchObject({ ok: false, error: { code: 'CONFLICTO', message: 'No puedes desactivar tu propio usuario.' } });
  expect(await invoke(page, 'users.update', { id: me.data.id, role: 'personal' }))
    .toMatchObject({ ok: false, error: { code: 'CONFLICTO', message: 'No puedes cambiar tu propio rol.' } });
  await expect(fila(ADMIN.name)).toContainText('Administrador');
  await expect(fila(ADMIN.name)).not.toContainText('Desactivado');

  // A un personal sí se le puede desactivar (con confirmación), y ya no aparece para entrar.
  await fila(ANA.name).getByRole('button', { name: 'Desactivar' }).click();
  await fila(ANA.name).getByRole('button', { name: 'Sí, desactivar' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(`${ANA.name} quedó desactivado.`);
  await expect(fila(ANA.name)).toContainText('Desactivado');
  await page.getByRole('button', { name: 'Volver' }).click();
  await salir(page);
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ana\b/ })).toHaveCount(0);
});
