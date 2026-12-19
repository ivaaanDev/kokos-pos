// E2e de la D1b: el Menú (catálogo y zonas). Van en serie sobre una sola carpeta de datos.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearPrimerAdmin, entrar, esperarVenta, intentarEntrar, invoke, launch, salir } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const BETO = { name: 'Beto', temporal: 'temporal-beto', password: 'clave-de-beto' };

let dataDir: string;
let app: ElectronApplication;
let page: Page;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-catalogo-'));
  ({ app, page } = await launch(dataDir));
});

test.afterAll(async () => {
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const tab = (name: string) => page.getByRole('tab', { name });
// Los avisos del marco van aparte, fuera de la pantalla.
const status = () => page.getByRole('main').getByRole('status');
const fila = (name: string | RegExp) => page.getByRole('button', { name });
const guardar = (label: string) => page.getByRole('button', { name: label });

interface CatalogData { categories: Array<{ name: string }>; products: Array<{ name: string; priceCents: number; freeSpecialties: number; extraSpecialtyPriceCents: number; chargesDelivery: boolean }>; modifiers: Array<{ name: string; priceCents: number }>; zones: Array<{ name: string; costCents: number; chargeMode: string }> }
const catalogo = async () => ((await invoke(page, 'catalog.get')) as { ok: true; data: CatalogData }).data;

test('el admin arma el menú: categoría, especialidades, extras, producto y zona', async () => {
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
  await page.getByRole('button', { name: 'Menú' }).click();
  await expect(page.getByRole('heading', { name: 'Menú' })).toBeVisible();

  // Categoría con emoji de la rejilla.
  await tab('Categorías').click();
  await page.getByRole('button', { name: 'Nueva categoría' }).click();
  await page.getByLabel('Nombre').fill('Pizzas');
  await expect(page.getByRole('group', { name: 'Emoji' }).getByRole('button')).toHaveCount(24);
  await page.getByRole('button', { name: 'Guardar categoría' }).click();
  await expect(page.getByRole('alert')).toHaveText('Elige un emoji.');
  await page.getByRole('button', { name: '🍕' }).click();
  await expect(page.getByRole('button', { name: '🍕' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Guardar categoría' }).click();
  await expect(status()).toHaveText('Se guardó «Pizzas».');

  // El mismo nombre con otras mayúsculas y acentos no entra.
  await page.getByRole('button', { name: 'Nueva categoría' }).click();
  await page.getByLabel('Nombre').fill('PÍZZAS');
  await page.getByRole('button', { name: '🍔' }).click();
  await page.getByRole('button', { name: 'Guardar categoría' }).click();
  await expect(page.getByRole('alert')).toHaveText('Ya existe una categoría «Pizzas».');
  await page.getByRole('button', { name: 'Volver' }).click();

  // Grupo de especialidades; para un segundo grupo de Pizzas la casilla sale deshabilitada y dice por qué.
  await tab('Especialidades y extras').click();
  await page.getByRole('button', { name: 'Nuevo grupo' }).click();
  await page.getByLabel('Nombre').fill('Especialidades');
  await page.getByLabel('Categoría').selectOption({ label: '🍕 Pizzas' });
  await page.getByRole('checkbox', { name: 'Es de especialidades' }).check();
  await guardar('Guardar grupo').click();
  await expect(status()).toHaveText('Se guardó «Especialidades».');

  await page.getByRole('button', { name: 'Nuevo grupo' }).click();
  await page.getByLabel('Nombre').fill('Extras');
  await page.getByLabel('Categoría').selectOption({ label: '🍕 Pizzas' });
  await expect(page.getByRole('checkbox', { name: 'Es de especialidades' })).toBeDisabled();
  await expect(page.getByText('Pizzas ya tiene un grupo de especialidades.')).toBeVisible();
  await guardar('Guardar grupo').click();
  await expect(status()).toHaveText('Se guardó «Extras».');

  // Una especialidad no pide precio; un extra sí.
  await page.getByRole('button', { name: 'Agregar especialidad a Especialidades' }).click();
  await expect(page.getByLabel('Precio extra')).toHaveCount(0);
  await expect(page.getByText('Se cobra el precio extra del producto.')).toBeVisible();
  await page.getByLabel('Nombre').fill('Hawaiana');
  await guardar('Guardar especialidad').click();
  await expect(status()).toHaveText('Se guardó «Hawaiana».');

  await page.getByRole('button', { name: 'Agregar extra a Extras' }).click();
  await page.getByLabel('Nombre').fill('Queso extra');
  await page.getByLabel('Precio extra').fill('25,00');
  await expect(page.getByText('Escribe el importe en pesos, por ejemplo 180 o 1,250.50.')).toBeVisible();
  await page.getByLabel('Precio extra').fill('25');
  await guardar('Guardar extra').click();
  await expect(status()).toHaveText('Se guardó «Queso extra».');

  // Producto: la sección Especialidades aparece al elegir Pizzas; «Cobra envío» viene apagado.
  await tab('Productos').click();
  await page.getByRole('button', { name: 'Nuevo producto' }).click();
  await expect(page.getByText('Elige la categoría para ver sus opciones.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Cobra envío' })).not.toBeChecked();
  await page.getByLabel('Nombre').fill('Pizza grande');
  await page.getByLabel('Categoría').selectOption({ label: '🍕 Pizzas' });
  await expect(page.getByRole('group', { name: 'Especialidades' })).toBeVisible();
  await page.getByLabel('Precio base').fill('0');
  await expect(page.getByText('El precio es $0.00. Revisa que sea correcto.')).toBeVisible();
  await page.getByLabel('Precio base').fill('1,180.50');
  await page.getByLabel('Cuántas son gratis').fill('3');
  await page.getByLabel('Precio de cada extra').fill('30');
  await guardar('Guardar producto').click();
  await expect(status()).toHaveText('Se guardó «Pizza grande».');
  await expect(fila(/Pizza grande/)).toContainText('$1,180.50');

  // Zona de esta sucursal.
  await tab('Zonas').click();
  await page.getByRole('button', { name: 'Nueva zona' }).click();
  await page.getByLabel('Nombre').fill('Centro');
  await page.getByLabel('Costo').fill('30');
  await expect(page.getByRole('radio', { name: 'Por viaje' })).toBeChecked();
  await guardar('Guardar zona').click();
  await expect(status()).toHaveText('Se guardó «Centro».');

  const data = await catalogo();
  expect(data.products).toEqual([expect.objectContaining({ name: 'Pizza grande', priceCents: 118050, freeSpecialties: 3, extraSpecialtyPriceCents: 3000, chargesDelivery: false })]);
  expect(data.modifiers.map((m) => [m.name, m.priceCents])).toEqual([['Hawaiana', 0], ['Queso extra', 2500]]);
  expect(data.zones).toEqual([expect.objectContaining({ name: 'Centro', costCents: 3000, chargeMode: 'per_trip' })]);
});

test('desactivar pide confirmación, esconde el producto y «Ver desactivados» lo muestra; reactivar pide la categoría', async () => {
  await tab('Productos').click();
  await fila(/Pizza grande/).click();
  await page.getByRole('button', { name: 'Desactivar' }).click();
  await expect(page.getByText('¿Desactivar «Pizza grande»? Ya no se podrá vender.')).toBeVisible();
  await page.getByRole('button', { name: 'No' }).click();
  await page.getByRole('button', { name: 'Desactivar' }).click();
  await page.getByRole('button', { name: 'Sí, desactivar' }).click();
  await expect(status()).toHaveText('Se desactivó «Pizza grande».');
  await expect(fila(/Pizza grande/)).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Ver desactivados' }).check();
  await expect(fila(/Pizza grande/)).toContainText('Desactivado');

  // Con la categoría desactivada, el producto no se reactiva.
  await tab('Categorías').click();
  await fila(/Pizzas/).click();
  await page.getByRole('button', { name: 'Desactivar' }).click();
  await page.getByRole('button', { name: 'Sí, desactivar' }).click();
  await expect(status()).toHaveText('Se desactivó «Pizzas».');

  await tab('Productos').click();
  await fila(/Pizza grande/).click();
  await page.getByRole('button', { name: 'Activar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Activa primero la categoría «Pizzas».');
  await page.getByRole('button', { name: 'Volver' }).click();

  await tab('Categorías').click();
  await fila(/Pizzas/).click();
  await page.getByRole('button', { name: 'Activar' }).click();
  await expect(status()).toHaveText('Se activó «Pizzas».');
  await tab('Productos').click();
  await fila(/Pizza grande/).click();
  await page.getByRole('button', { name: 'Activar' }).click();
  await expect(status()).toHaveText('Se activó «Pizza grande».');

  // main valida la entrada aunque la ventana mande otra cosa.
  expect(await invoke(page, 'catalog.setActive', { entity: 'product', id: 'no-es-uuid', active: true })).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
  await page.getByRole('button', { name: 'Volver' }).click();
});

test('un personal sin catalogo.editar no ve Menú, y main tampoco le deja cambiar nada', async () => {
  expect(await invoke(page, 'users.create', { name: BETO.name, role: 'personal', password: BETO.temporal })).toMatchObject({ ok: true });
  await salir(page);
  await intentarEntrar(page, BETO.name, BETO.temporal);
  await page.getByLabel('Contraseña actual').fill(BETO.temporal);
  await page.getByLabel('Contraseña nueva', { exact: true }).fill(BETO.password);
  await page.getByLabel('Repite la contraseña nueva').fill(BETO.password);
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await esperarVenta(page, BETO.name);

  await expect(page.getByRole('button', { name: 'Menú' })).toHaveCount(0);
  expect(await invoke(page, 'catalog.saveCategory', { name: 'Postres', emoji: '🍰' }))
    .toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
  // Leer sí puede: la venta lo necesitará.
  expect((await catalogo()).categories.map((c) => c.name)).toEqual(['Pizzas']);
  await salir(page);
});

test('al reabrir la app, el catálogo sigue', async () => {
  await app.close();
  ({ app, page } = await launch(dataDir));
  await entrar(page, ADMIN.name, ADMIN.password);
  const data = await catalogo();
  expect(data.categories.map((c) => c.name)).toEqual(['Pizzas']);
  expect(data.products.map((p) => p.name)).toEqual(['Pizza grande']);
  expect(data.zones.map((z) => z.name)).toEqual(['Centro']);
});
