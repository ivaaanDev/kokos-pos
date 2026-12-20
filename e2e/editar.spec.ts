// E2e de la E2b: editar un pedido guardado, con la impresora simulada. Van en serie sobre una sola carpeta de datos.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirCaja, crearPrimerAdmin, entrar, invoke, launch } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const FAKE = 'Simulada';

let dataDir: string;
let app: ElectronApplication | null = null;
let page: Page;
let pizza: { id: string; categoryId: string };

test.describe.configure({ mode: 'serial' });

interface Ok<T> { ok: true; data: T }
interface Guardado {
  kitchen: string;
  totalCents: number;
  order: { lines: Array<{ name: string; quantity: number; amountCents: number }>; payments: Array<{ kind: string; method: string; amountCents: number }> };
}
const pestana = (name: string) => page.getByRole('button', { name, exact: true });
const renglon = (name: string) => page.getByRole('region', { name: 'Pedidos abiertos' }).getByRole('button', { name: new RegExp(name) });
const detalle = (name: string) => page.getByRole('region', { name, exact: true });
const producto = (name: string) => page.getByRole('region', { name: 'Productos' }).getByRole('button', { name: new RegExp(name) });
const dialogo = (name: string) => page.getByRole('dialog', { name });
const impresora = (estado: 'lista' | 'atorada') => writeFileSync(join(dataDir, 'impresora-simulada.txt'), estado);
/** Lo que pasó por la impresora simulada, en orden. */
const papeles = () => [...readFileSync(join(dataDir, 'logs', 'main.log'), 'utf8').matchAll(/\[impresión\] (.+ \([^)]*\)) resultado=printed/g)].map((m) => m[1]);
/** El texto de los trabajos que recibió la impresora simulada, en orden. */
const impresiones = () => readdirSync(join(dataDir, 'impresiones')).sort().map((name) => readFileSync(join(dataDir, 'impresiones', name), 'utf8'));
const guardar = async (extra: object): Promise<string> => {
  const id = crypto.randomUUID();
  expect(await invoke(page, 'orders.save', { id, serviceType: 'pickup', items: [{ productId: pizza.id, quantity: 1, modifierIds: [] }], ...extra })).toMatchObject({ ok: true });
  return id;
};
const leer = async (id: string) => ((await invoke(page, 'orders.get', { id })) as Ok<Guardado>).data;
const renglones = async (id: string) => (await leer(id)).order.lines.map((l) => [l.name, l.quantity, l.amountCents]);
const editar = async (name: string, folio: number) => {
  await pestana('Comandas').click();
  await renglon(name).click();
  await detalle(name).getByRole('button', { name: 'Editar' }).click();
  return detalle(`Pedido ${folio}`);
};

let mesa: string;

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-editar-'));
  process.env['POS_FAKE_PRINTER'] = FAKE;
  ({ app, page } = await launch(dataDir));
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
  await abrirCaja(page);
  await invoke(page, 'printer.select', { printer: FAKE });
  const category = (await invoke(page, 'catalog.saveCategory', { name: 'Comida', emoji: '🍕' })) as Ok<{ id: string }>;
  const crear = async (name: string, priceCents: number): Promise<string> =>
    ((await invoke(page, 'catalog.saveProduct', {
      categoryId: category.data.id, name, priceCents, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
    })) as Ok<{ product: { id: string } }>).data.product.id;
  pizza = { id: await crear('Pizza', 18000), categoryId: category.data.id };
  await crear('Papas', 5000);
  // Venta lee el catálogo al entrar.
  await pestana('Ajustes').click();
  await pestana('Venta').click();
});

test.afterAll(async () => {
  delete process.env['POS_FAKE_PRINTER'];
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('agregar y quitar: cocina recibe el cambio, el precio guardado no se mueve y el pedido en curso sigue ahí', async () => {
  mesa = await guardar({ serviceType: 'dine_in', customerName: 'Mesa 3' });
  await expect.poll(papeles).toEqual(['Pedido 1 (cocina)']);
  await producto('Papas').click(); // un pedido a medias, que no se debe perder
  await expect(page.getByRole('button', { name: 'Cobrar $50.00' })).toBeVisible();
  // El Menú cambia después de guardar la mesa.
  await invoke(page, 'catalog.saveProduct', { id: pizza.id, categoryId: pizza.categoryId, name: 'Pizza', priceCents: 30000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0 });

  const pedido = await editar('Mesa 3', 1);
  const cambios = pedido.getByRole('button', { name: 'Guardar cambios' });
  await expect(pedido).toContainText('$180.00');
  await expect(cambios).toBeDisabled();
  await producto('Papas').click();
  await producto('Papas').click();
  await expect(pedido.getByRole('button', { name: /Papas/ })).toContainText('Agregado, sin mandar a cocina');
  await pedido.getByRole('button', { name: /Pizza/ }).click();
  await dialogo('Pizza').getByRole('button', { name: 'Agregar uno' }).click();
  await dialogo('Pizza').getByRole('button', { name: 'Guardar $360.00' }).click(); // no $600.00
  await expect(pedido.getByRole('button', { name: /Pizza/ })).toContainText('Cambiado, sin mandar a cocina');
  await cambios.click();

  await expect(page.getByText('Mesa 3: cambios guardados. Se mandó a cocina lo agregado.')).toBeVisible();
  await expect(detalle('Mesa 3')).toContainText('$460.00');
  expect(await renglones(mesa)).toEqual([['Pizza', 2, 36000], ['Papas', 2, 10000]]);
  await expect.poll(papeles).toEqual(['Pedido 1 (cocina)', 'Pedido 1 (cocina)']);
  expect((await leer(mesa)).kitchen).toBe('out');
  expect(impresiones().at(-1)).toMatch(/AGREGADO\n1 x PIZZA\n2 x PAPAS\n-+\n\[CORTE\]\n$/);

  await pestana('Venta').click();
  await expect(page.getByRole('heading', { name: 'Pedido', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cobrar $50.00' })).toBeVisible();
});

test('salir con cambios pregunta: seguir, descartar o guardar; sin cambios sale directo', async () => {
  const pedido = await editar('Mesa 3', 1);
  await pedido.getByRole('button', { name: 'Volver' }).click();
  await expect(detalle('Mesa 3')).toBeVisible();

  await editar('Mesa 3', 1);
  await producto('Papas').click();
  await pedido.getByRole('button', { name: 'Volver' }).click();
  const pregunta = dialogo('Tienes cambios sin guardar');
  await expect(pregunta).toContainText('Agregaste 1 Papas a Mesa 3. Cocina todavía no lo recibe.');
  await pregunta.getByRole('button', { name: 'Cerrar' }).click();
  await expect(pedido).toContainText('$510.00');

  // Otra pestaña no pierde la edición; la de Comandas pregunta.
  await pestana('Ajustes').click();
  await pestana('Comandas').click();
  await pregunta.getByRole('button', { name: 'Descartar cambios' }).click();
  await expect(detalle('Mesa 3')).toContainText('$460.00');
  const before = papeles().length;

  await editar('Mesa 3', 1);
  await pedido.getByRole('button', { name: /Papas/ }).click();
  await dialogo('Papas').getByRole('button', { name: 'Quitar del pedido' }).click();
  await pestana('Comandas').click();
  await expect(pregunta).toContainText('Quitaste 2 Papas.');
  await pregunta.getByRole('button', { name: 'Guardar y mandar a cocina' }).click();
  await expect(page.getByText('Se mandó a cocina lo quitado.')).toBeVisible();
  expect(await renglones(mesa)).toEqual([['Pizza', 2, 36000]]);
  await expect.poll(() => papeles().length).toBe(before + 1);
});

test('una mesa no se queda vacía ni sin nombre', async () => {
  const pedido = await editar('Mesa 3', 1);
  await pedido.getByRole('button', { name: /Mesa 3/ }).click();
  const datos = dialogo('Datos del pedido');
  await datos.getByLabel('Mesa o nombre').fill('');
  await datos.getByRole('button', { name: 'Guardar' }).click();
  await expect(datos.getByText('Escribe la mesa o el nombre.')).toBeVisible();
  await datos.getByRole('button', { name: 'Volver' }).click();
  await pedido.getByRole('button', { name: /Pizza/ }).click();
  await dialogo('Pizza').getByRole('button', { name: 'Quitar del pedido' }).click();
  await expect(pedido.getByText('Para quitar todo, cancela el pedido en Comandas')).toBeVisible();
  await expect(pedido.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
  await pedido.getByRole('button', { name: 'Volver' }).click();
  await dialogo('Tienes cambios sin guardar').getByRole('button', { name: 'Descartar cambios' }).click();
});

test('cobrar con cambios guarda, cobra y manda lo agregado en un solo paso', async () => {
  const before = papeles().length;
  const pedido = await editar('Mesa 3', 1);
  await producto('Papas').click();
  await pedido.getByRole('button', { name: 'Cobrar $410.00' }).click();
  await expect(dialogo('Cobrar Mesa 3')).toBeVisible();
  await page.keyboard.type('500');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Mesa 3: cobrado. Se mandó a cocina lo agregado.')).toBeVisible();
  await expect(detalle('Detalle').getByRole('status')).toHaveText('Cambio$90.00');
  await expect(renglon('Mesa 3')).toHaveCount(0);
  expect((await leer(mesa)).order.payments).toMatchObject([{ kind: 'payment', amountCents: 41000 }]);
  await expect.poll(() => papeles().slice(before)).toEqual(['Pedido 1 (ticket y cocina)']);
  expect(impresiones().at(-1)).toMatch(/TOTAL[\s\S]*\[CAJÓN\]\n\[CORTE\]\n[\s\S]*AGREGADO\n1 x PAPAS[\s\S]*\[CORTE\]\n$/);
});

test('editar por debajo de lo pagado pide motivo y devuelve la diferencia', async () => {
  const id = await guardar({ customerName: 'Laura', scheduledFor: '2099-12-19T20:00:00.000Z', items: [{ productId: pizza.id, quantity: 2, modifierIds: [] }] });
  await invoke(page, 'orders.collect', { id, payments: [{ id: crypto.randomUUID(), method: 'card', amountCents: 60000 }], paysInFull: true, markDelivered: false, printTicket: false });
  const pedido = await editar('Laura', 2);
  await pedido.getByRole('button', { name: /Pizza/ }).click();
  await dialogo('Pizza').getByRole('button', { name: 'Quitar uno' }).click();
  await dialogo('Pizza').getByRole('button', { name: 'Guardar $300.00' }).click();
  await expect(pedido).toContainText('Por devolver');
  await expect(pedido.getByRole('button', { name: /^Cobrar/ })).toHaveCount(0);
  await pedido.getByRole('button', { name: 'Guardar cambios' }).click();
  const devolver = dialogo('Devolver lo que sobra');
  await expect(devolver).toContainText('Devolver $300.00 por');
  await devolver.getByRole('button', { name: 'Guardar y devolver' }).click();
  await expect(devolver.getByText('Escribe el motivo.')).toBeVisible();
  await devolver.getByText('Efectivo', { exact: true }).click();
  await devolver.getByText('Lo pidió el cliente').click();
  await devolver.getByRole('button', { name: 'Guardar y devolver' }).dblclick(); // dos toques: un solo reembolso
  await expect(page.getByText('Encargo de Laura: cambios guardados. Saca $300.00 del cajón.')).toBeVisible();
  expect((await leer(id)).order.payments).toMatchObject([{ kind: 'payment' }, { kind: 'refund', method: 'cash', amountCents: 30000 }]);
  await expect(detalle('Laura')).toContainText('Reembolso en efectivo');
});

test('si el papel del cambio no sale, la caja lo dice y deja reimprimir la orden completa', async () => {
  const id = await guardar({ customerName: 'Pedro' });
  await expect.poll(async () => (await leer(id)).kitchen).toBe('out');
  impresora('atorada');
  const pedido = await editar('Pedro', 3);
  await producto('Papas').click();
  await pedido.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(detalle('Pedro').getByText('La orden de cocina está en espera de la impresora.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar impresión' }).click({ timeout: 30_000 });
  const banda = detalle('Pedro').getByText('A cocina le falta el último cambio');
  await expect(banda).toBeVisible({ timeout: 30_000 });
  impresora('lista');
  await detalle('Pedro').getByRole('button', { name: 'Reimprimir cocina' }).click();
  await expect(banda).toHaveCount(0);
  await expect.poll(async () => (await leer(id)).kitchen).toBe('out');
});

test('si el pedido cambió mientras se editaba, no se guarda encima', async () => {
  const id = await guardar({ customerName: 'Sofía' });
  const pedido = await editar('Sofía', 4);
  await producto('Papas').click();
  await invoke(page, 'orders.collect', { id, payments: [{ id: crypto.randomUUID(), method: 'card', amountCents: 10000 }], paysInFull: false, markDelivered: false, printTicket: false });
  await pedido.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText(/El pedido 4 cambió mientras lo editabas/)).toBeVisible();
  expect(await renglones(id)).toEqual([['Pizza', 1, 30000]]);
  await pedido.getByRole('button', { name: 'Volver' }).click();
  await dialogo('Tienes cambios sin guardar').getByRole('button', { name: 'Descartar cambios' }).click();
  await expect(detalle('Sofía')).toContainText('Resta');
});
