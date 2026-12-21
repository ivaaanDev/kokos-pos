// E2e de la E1a: armar un pedido en Venta y guardarlo como mesa, comanda o encargo, con la impresora simulada.
// Van en serie sobre una sola carpeta de datos.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearPrimerAdmin, entrar, intentarEntrar, invoke, launch, salir } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const BETO = { name: 'Beto', temporal: 'temporal-beto', password: 'clave-de-beto' };
const FAKE = 'Simulada';

let dataDir: string;
let app: ElectronApplication;
let page: Page;

test.describe.configure({ mode: 'serial' });

interface Ok<T> { ok: true; data: T }
const crear = async (channel: string, input: unknown): Promise<string> => {
  const result = await invoke(page, channel, input) as Ok<{ id?: string; product?: { id: string } }>;
  expect(result, channel).toMatchObject({ ok: true });
  return result.data.id ?? result.data.product!.id;
};
const producto = (name: string | RegExp) => page.getByRole('region', { name: 'Productos' }).getByRole('button', { name });
const pedido = () => page.getByRole('region', { name: 'Pedido' });
const total = (amount: string) => expect(pedido().locator('output')).toHaveText(amount);
const guardar = (name: string) => pedido().getByRole('button', { name }).click();
const datos = async () => {
  await pedido().getByRole('button', { name: /Pasa a recoger|Domicilio|Comer aquí/ }).click();
  return page.getByRole('dialog', { name: 'Datos del pedido' });
};
/** React Aria pone el radio debajo de su mosaico: se toca el texto, como lo hace una persona. */
const elegir = (name: string) => page.getByRole('dialog').getByText(name, { exact: true }).click();
/** Los papeles que pasaron por la impresora simulada. */
const papeles = () => [...readFileSync(join(dataDir, 'logs', 'main.log'), 'utf8').matchAll(/\[impresión\] (Pedido \d+ \([^)]*\)) resultado=printed/g)].map((m) => m[1]);
const enCurso = async () => ((await invoke(page, 'sale.get')) as Ok<{ draft: { id: string; items: unknown[] } | null; lastFolio: number | null }>).data;

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-venta-'));
  process.env['POS_FAKE_PRINTER'] = FAKE;
  ({ app, page } = await launch(dataDir));
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
  await invoke(page, 'printer.select', { printer: FAKE });
  const pizzas = await crear('catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' });
  const bebidas = await crear('catalog.saveCategory', { name: 'Bebidas', emoji: '🥤' });
  const extras = await crear('catalog.saveGroup', { categoryId: pizzas, name: 'Extras', isSpecialty: false });
  const especialidades = await crear('catalog.saveGroup', { categoryId: pizzas, name: 'Las especialidades', isSpecialty: true });
  for (const name of ['Hawaiana', 'Jamón', 'Mexicana', 'Pepperoni']) await crear('catalog.saveModifier', { groupId: especialidades, name });
  await crear('catalog.saveModifier', { groupId: extras, name: 'Queso extra', priceCents: 3000 });
  await crear('catalog.saveProduct', { categoryId: pizzas, name: 'Pizza grande', priceCents: 22000, chargesDelivery: true, freeSpecialties: 3, extraSpecialtyPriceCents: 2000 });
  await crear('catalog.saveProduct', { categoryId: bebidas, name: 'Refresco 2 L', priceCents: 5000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0 });
  await crear('catalog.saveZone', { name: 'Centro', costCents: 2500, chargeMode: 'per_trip' });
  await crear('catalog.saveZone', { name: 'Fuera', costCents: 5000, chargeMode: 'per_item' });
  // Venta lee el catálogo al entrar.
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('button', { name: 'Venta', exact: true }).click();
});

test.afterAll(async () => {
  delete process.env['POS_FAKE_PRINTER'];
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('Venta abre vacía, filtra por categoría y busca sin acentos', async () => {
  await expect(pedido().getByText('Sin productos aún')).toBeVisible();
  await expect(pedido().getByRole('button', { name: 'Guardar comanda' })).toBeDisabled();
  await expect(pedido().getByRole('button', { name: 'Vaciar' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Bebidas' }).click();
  await expect(producto(/Pizza/)).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Buscar producto' }).fill('PÍZZA');
  await expect(producto(/Pizza grande/)).toBeVisible();
  await page.getByRole('button', { name: 'Borrar búsqueda' }).click();
  await page.getByRole('radio', { name: 'Todas' }).click();
  await expect(producto(/Refresco/)).toBeVisible();
});

test('especialidades primero, contador, y la cuarta se cobra', async () => {
  await producto(/Pizza grande/).click();
  const dialog = page.getByRole('dialog', { name: 'Pizza grande' });
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveText(['Las especialidades', 'Extras']);
  const opcion = (name: string) => dialog.getByRole('button', { name });
  await expect(dialog.getByText('0 de 3 gratis · la extra $20.00')).toBeVisible();
  await opcion('Hawaiana').click();
  await opcion('Pepperoni').click();
  await expect(dialog.getByText('2 de 3 gratis · la extra $20.00')).toBeVisible();
  await opcion('Mexicana').click();
  await expect(opcion('Jamón')).toContainText('+$20.00');
  await opcion('Jamón').click();
  await expect(dialog.getByText('3 de 3 gratis · 1 extra +$20.00')).toBeVisible();
  await opcion('Jamón').click();
  await opcion('Queso extra').click();
  await dialog.getByLabel('Nota para cocina').fill('sin cebolla');
  await dialog.getByRole('button', { name: 'Agregar $250.00' }).click();

  await producto(/Refresco/).click();
  await producto(/Refresco/).click();
  await expect(pedido().getByRole('button', { name: /Pizza grande/ })).toContainText('Hawaiana, Pepperoni, MexicanaQueso extra +$30.00Nota: sin cebolla');
  await expect(pedido().getByRole('button', { name: /Refresco/ })).toContainText('2');
  await total('$350.00');
  await expect(pedido().getByRole('button', { name: 'Cobrar $350.00' })).toBeEnabled();
});

test('un renglón se edita y se quita tocándolo', async () => {
  await pedido().getByRole('button', { name: /Refresco/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Refresco 2 L' });
  await dialog.getByRole('button', { name: 'Agregar uno' }).click();
  await dialog.getByRole('button', { name: 'Guardar $150.00' }).click();
  await total('$400.00');
  await pedido().getByRole('button', { name: /Refresco/ }).click();
  await page.getByRole('button', { name: 'Quitar del pedido' }).click();
  await total('$250.00');
});

test('«Vaciar» regresa todo con «Deshacer», y tocar un producto lo retira', async () => {
  const before = (await enCurso()).draft;
  await pedido().getByRole('button', { name: 'Vaciar' }).click();
  await expect(pedido().getByText('Sin productos aún')).toBeVisible();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await total('$250.00');
  await expect.poll(async () => (await enCurso()).draft).toEqual(before);

  await pedido().getByRole('button', { name: 'Vaciar' }).click();
  await expect(page.getByRole('button', { name: 'Deshacer' })).toBeVisible();
  await producto(/Refresco/).click();
  await expect(page.getByRole('button', { name: 'Deshacer' })).toHaveCount(0);
  await total('$50.00');
});

test('«Guardar mesa» pide la mesa, guarda y cocina imprime', async () => {
  await datos();
  await elegir('Comer aquí');
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await guardar('Guardar mesa');
  const dialog = page.getByRole('dialog', { name: 'Datos del pedido' });
  await expect(dialog.getByText('Escribe la mesa o el nombre.')).toBeVisible();
  await dialog.getByLabel('Mesa o nombre').fill('Mesa 3');
  await dialog.getByRole('button', { name: 'Guardar mesa' }).click();
  await expect(page.getByText('Mesa 3 guardada. Pedido 1.')).toBeVisible();
  await expect(pedido().getByText('Sin productos aún')).toBeVisible();
  await expect.poll(papeles).toEqual(['Pedido 1 (cocina)']);
});

test('un domicilio pide la zona, cobra el envío aparte y saca cocina y ticket', async () => {
  await producto(/Pizza grande/).click();
  await page.getByRole('button', { name: 'Agregar $220.00' }).click();
  const dialog = await datos();
  await elegir('Domicilio');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog.getByText('Elige la zona.')).toBeVisible();
  await elegir('Centro');
  await dialog.getByLabel('Dirección o referencia (opcional)').fill('Hidalgo 14');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(pedido().getByText('Domicilio, Centro')).toBeVisible();
  await expect(pedido().getByText('Envío a Centro')).toBeVisible();
  await total('$245.00');
  await guardar('Guardar comanda');
  await expect(page.getByText('Pedido 2 guardado.')).toBeVisible();
  await expect.poll(papeles).toEqual(['Pedido 1 (cocina)', 'Pedido 2 (ticket y cocina)']);
});

test('un encargo lleva fecha y hora, avisa que no tiene anticipo y no imprime nada', async () => {
  await producto(/Pizza grande/).click();
  await page.getByRole('button', { name: 'Agregar $220.00' }).click();
  const dialog = await datos();
  await elegir('Para después');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog.getByText('Elige la hora de entrega.')).toBeVisible();
  await dialog.getByLabel('Fecha de entrega').fill('2020-01-01');
  await dialog.getByLabel('Hora', { exact: true }).fill('14:00');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog.getByText('Esa hora ya pasó.')).toBeVisible();
  await dialog.getByLabel('Fecha de entrega').fill('2099-12-19');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(pedido().getByText('Pasa a recoger · sáb 19 dic 2099, 2:00 p. m.')).toBeVisible();
  await guardar('Guardar encargo');
  await expect(page.getByText('Encargo 3 guardado. Sin anticipo: el mínimo es $100.00.')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar aviso' }).click();
  expect(papeles()).toHaveLength(2);
});

test('main no duplica un reintento y rechaza el mismo UUID con otro contenido', async () => {
  const catalog = (await invoke(page, 'catalog.get')) as Ok<{ products: Array<{ id: string; name: string }> }>;
  const productId = catalog.data.products.find((p) => p.name === 'Refresco 2 L')!.id;
  const request = { id: crypto.randomUUID(), serviceType: 'pickup', items: [{ productId, quantity: 1, modifierIds: [] }] };
  expect(await invoke(page, 'orders.save', request)).toMatchObject({ ok: true, data: { folio: 4, papers: 'queued' } });
  expect(await invoke(page, 'orders.save', request)).toMatchObject({ ok: true, data: { folio: 4, papers: 'none' } });
  expect(await invoke(page, 'orders.save', { ...request, note: 'otra' })).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
  expect(await invoke(page, 'orders.save', { ...request, totalCents: 1 })).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
  await expect.poll(papeles).toHaveLength(3);
});

test('con la impresora atorada el pedido se guarda igual, y el aviso no quita el foco', async () => {
  writeFileSync(join(dataDir, 'impresora-simulada.txt'), 'atorada');
  await producto(/Refresco/).click();
  await guardar('Guardar comanda');
  const buscar = page.getByRole('searchbox', { name: 'Buscar producto' });
  await buscar.click();
  await page.keyboard.type('refresco');
  await expect(page.getByText('La impresora no respondió', { exact: true })).toBeVisible();
  await expect(page.getByText(/No ha salido: Pedido 5 \(cocina\)\./)).toBeVisible();
  await expect(buscar).toBeFocused();
  await expect(buscar).toHaveValue('refresco');
  await page.getByRole('button', { name: 'Cancelar impresión' }).click();
  await expect(page.getByText(/Se canceló\. No salió: Pedido 5 \(cocina\)\./)).toBeVisible();
  writeFileSync(join(dataDir, 'impresora-simulada.txt'), 'lista');
  expect((await enCurso()).lastFolio).toBe(5);
});

test('el pedido en curso sigue al ir al Menú y al cambiar de usuario; sin comanda.crear no se guarda', async () => {
  expect(await invoke(page, 'users.create', { name: BETO.name, role: 'personal', password: BETO.temporal, permissions: ['venta.cobrar'] })).toMatchObject({ ok: true });
  await producto(/Refresco/).click();
  await page.getByRole('button', { name: 'Menú' }).click();
  await page.getByRole('button', { name: 'Venta', exact: true }).click();
  await total('$50.00');

  await salir(page);
  await intentarEntrar(page, BETO.name, BETO.temporal);
  await expect(page.getByLabel('Contraseña actual')).toBeVisible();
  expect(await invoke(page, 'auth.changePassword', { current: BETO.temporal, next: BETO.password })).toMatchObject({ ok: true });
  await total('$50.00');
  await expect(pedido().getByRole('button', { name: /^Guardar/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Menú' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ajustes' })).toHaveCount(0);
  const { draft } = await enCurso();
  expect(await invoke(page, 'orders.save', draft)).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
});

test('cada quien cambia su contraseña desde su menú', async () => {
  await page.getByRole('button', { name: `Usuario: ${BETO.name}` }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Cambiar usuario', 'Cambiar contraseña']);
  await page.getByRole('menuitem', { name: 'Cambiar contraseña' }).click();
  await page.getByLabel('Contraseña actual').fill(BETO.password);
  await page.getByLabel('Contraseña nueva', { exact: true }).fill('otra-clave-beto');
  await page.getByLabel('Repite la contraseña nueva').fill('otra-clave-beto');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.getByText('Contraseña cambiada.')).toBeVisible();
  await total('$50.00');
});
