// E2e de la E2a: la pestaña Comandas con la impresora simulada. Van en serie sobre una sola carpeta de datos.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirCaja, crearPrimerAdmin, entrar, invoke, launch } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const FAKE = 'Simulada';
/** main no acepta una entrega en el pasado. Son solo 2 segundos para casi nunca cruzar la medianoche; después queda atrasado. */
const enUnMomento = (): string => new Date(Date.now() + 2_000).toISOString();

let dataDir: string;
let app: ElectronApplication | null = null;
let page: Page;
let pizza: string;

test.describe.configure({ mode: 'serial' });

interface Ok<T> { ok: true; data: T }
const lista = () => page.getByRole('region', { name: 'Pedidos abiertos' });
const grupo = (name: string) => lista().getByRole('region', { name });
const renglon = (name: string) => lista().getByRole('button', { name: new RegExp(name) });
const detalle = (name: string) => page.getByRole('region', { name, exact: true });
const dialogo = (name: string) => page.getByRole('dialog', { name });
const impresora = (estado: 'lista' | 'atorada') => writeFileSync(join(dataDir, 'impresora-simulada.txt'), estado);
/** Lo que pasó por la impresora simulada, en orden. */
const papeles = () => [...readFileSync(join(dataDir, 'logs', 'main.log'), 'utf8').matchAll(/\[impresión\] (.+ \([^)]*\)) resultado=printed/g)].map((m) => m[1]);
/** Guarda un pedido de $180.00 y responde su id. */
const guardar = async (extra: object): Promise<string> => {
  const id = crypto.randomUUID();
  expect(await invoke(page, 'orders.save', { id, serviceType: 'pickup', items: [{ productId: pizza, quantity: 1, modifierIds: [] }], ...extra })).toMatchObject({ ok: true });
  return id;
};
const pago = (method: string, amountCents: number) => ({ id: crypto.randomUUID(), method, amountCents });
const cobrar = (id: string, payment: object, paysInFull: boolean) =>
  invoke(page, 'orders.collect', { id, payments: [payment], paysInFull, markDelivered: false, printTicket: false });
const leer = async (id: string) => ((await invoke(page, 'orders.get', { id })) as Ok<{ order: { cancelledAt: string | null; payments: Array<{ kind: string; amountCents: number }> } }>).data.order;

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-comandas-'));
  process.env['POS_FAKE_PRINTER'] = FAKE;
  ({ app, page } = await launch(dataDir));
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
  await abrirCaja(page);
  await invoke(page, 'printer.select', { printer: FAKE });
  const category = (await invoke(page, 'catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' })) as Ok<{ id: string }>;
  const saved = (await invoke(page, 'catalog.saveProduct', {
    categoryId: category.data.id, name: 'Pizza', priceCents: 18000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
  })) as Ok<{ product: { id: string } }>;
  pizza = saved.data.product.id;
});

test.afterAll(async () => {
  delete process.env['POS_FAKE_PRINTER'];
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('una mesa sale en «Ahora» sin recargar; se imprime su cuenta, se cobra y se va de la lista', async () => {
  await page.getByRole('button', { name: 'Comandas' }).click();
  await expect(lista().getByText('No hay pedidos abiertos')).toBeVisible();
  await guardar({ serviceType: 'dine_in', customerName: 'Mesa 3' });
  await guardar({ customerName: 'Laura' });
  await expect(grupo('Ahora').getByRole('button')).toHaveCount(2);
  await expect(lista().getByRole('radio', { name: 'Mesas 1' })).toBeVisible();

  await renglon('Mesa 3').click();
  const mesa = detalle('Mesa 3');
  await expect(mesa).toContainText('Tomó Ivan');
  await expect.poll(papeles).toEqual(['Pedido 1 (cocina)', 'Pedido 2 (cocina)']);
  await mesa.getByRole('button', { name: 'Imprimir' }).click();
  await page.getByRole('menuitem', { name: 'Imprimir cuenta' }).click();
  await expect.poll(papeles).toContain('Cuenta del pedido 1 (ticket)'); // sin cajón
  await mesa.getByRole('button', { name: 'Imprimir' }).click();
  await page.getByRole('menuitem', { name: 'Reimprimir cocina' }).click();
  await expect.poll(() => papeles().filter((papel) => papel === 'Pedido 1 (cocina)')).toHaveLength(2);

  await mesa.getByRole('button', { name: 'Cobrar $180.00' }).click();
  const cobro = dialogo('Cobrar Mesa 3');
  await expect(cobro.getByText('Marcar como entregado')).toHaveCount(0);
  await page.keyboard.type('200');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Mesa 3: cobrado.')).toBeVisible();
  await expect(renglon('Mesa 3')).toHaveCount(0);
  await expect(detalle('Detalle').getByRole('status')).toHaveText('Cambio$20.00');
  await expect.poll(papeles).toContain('Pedido 1 (ticket)');
  await renglon('Laura').click();
  await expect(page.getByText('Cambio', { exact: true })).toHaveCount(0);
});

test('buscar por folio o por nombre, sin importar el filtro', async () => {
  await lista().getByText('Mesas 0').click();
  await expect(lista().getByText('No hay pedidos aquí.')).toBeVisible();
  const buscar = page.getByLabel('Buscar nombre o pedido');
  for (const texto of ['2', 'Pedido 2', 'LAURA']) {
    await buscar.fill(texto);
    await expect(renglon('Laura')).toBeVisible();
  }
  await buscar.fill('99');
  await expect(lista().getByText('No hay pedidos abiertos con «99».')).toBeVisible();
  await buscar.fill('');
  await lista().getByText('Todas 1').click();
});

test('un encargo: cocina, anticipo, cobro con entrega y «Deshacer»', async () => {
  const id = await guardar({ customerName: 'Jorge', scheduledFor: enUnMomento() });
  await guardar({ customerName: 'Para el 2099', scheduledFor: '2099-12-19T20:00:00.000Z' });
  await expect(grupo('Próximos encargos').getByRole('button')).toHaveCount(1);
  await grupo('Encargos de hoy').getByRole('button', { name: /Jorge/ }).click();
  const encargo = detalle('Jorge');
  expect(await cobrar(id, pago('card', 8000), false)).toMatchObject({ ok: true, data: { balanceCents: 10000 } });
  await expect(encargo).toContainText('Anticipo con tarjeta');
  await expect(encargo.getByRole('button', { name: 'Marcar entregado' })).toHaveCount(0);

  // Sin mandarlo a cocina, el cobro avisa.
  await encargo.getByRole('button', { name: 'Cobrar $100.00' }).click();
  const cobro = dialogo('Cobrar encargo de Jorge');
  await expect(cobro.getByRole('region', { name: 'Resumen' })).toContainText('Total $180.00 · Ya pagó $80.00');
  await expect(cobro.getByRole('checkbox', { name: 'Marcar como entregado' })).toBeChecked();
  await expect(cobro.getByText(/Todavía no se manda a cocina/)).toBeVisible();
  await cobro.getByLabel('Monto a cobrar').fill('50'); // con saldo no se entrega
  await expect(cobro.getByRole('checkbox', { name: 'Marcar como entregado' })).toBeDisabled();
  await cobro.getByRole('button', { name: 'Volver' }).click();

  await encargo.getByRole('button', { name: 'Mandar a cocina' }).click();
  await expect(page.getByText('Se mandó a cocina el encargo de Jorge.')).toBeVisible();
  await expect(encargo.getByText('Falta en cocina')).toHaveCount(0);

  await encargo.getByRole('button', { name: 'Cobrar $100.00' }).click();
  await expect(cobro.getByText(/Todavía no se manda a cocina/)).toHaveCount(0);
  await cobro.getByRole('button', { name: 'Cobrar $100.00' }).click();
  await expect(page.getByText('Encargo de Jorge: cobrado y entregado.')).toBeVisible();
  await expect(renglon('Jorge')).toHaveCount(0);

  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(renglon('Jorge')).toBeVisible();
  await encargo.getByRole('button', { name: 'Marcar entregado' }).click();
  await expect(page.getByText('Se entregó el encargo de Jorge.')).toBeVisible();
  await expect(renglon('Jorge')).toHaveCount(0);
});

test('cancelar pide motivo, dice cuánto sacar del cajón y avisa a cocina', async () => {
  const id = await guardar({ customerName: 'Rosa' });
  await cobrar(id, pago('card', 10000), false);
  await renglon('Rosa').click();
  await expect(detalle('Rosa')).toContainText('−$100.00');
  await expect.poll(papeles).toContain('Pedido 5 (cocina)');
  await detalle('Rosa').getByRole('button', { name: 'Cancelar pedido' }).click();
  const cancelar = dialogo('Cancelar el pedido 5');
  await expect(cancelar.getByText(/del cajón\.$/)).toHaveCount(0); // como pagó: tarjeta
  await cancelar.getByText('Efectivo', { exact: true }).click();
  await expect(cancelar.getByText('Saca $100.00 del cajón.')).toBeVisible();
  await cancelar.getByRole('button', { name: 'Cancelar pedido' }).click();
  await expect(cancelar.getByText('Escribe el motivo.')).toBeVisible();
  expect((await leer(id)).cancelledAt).toBeNull();

  await cancelar.getByText('Lo pidió el cliente').click();
  await cancelar.getByRole('button', { name: 'Cancelar pedido' }).dblclick(); // dos toques: una sola cancelación
  await expect(page.getByText('Pedido 5: cancelado. Saca $100.00 del cajón.')).toBeVisible();
  await expect(renglon('Rosa')).toHaveCount(0);
  expect((await leer(id)).payments).toMatchObject([{ kind: 'payment' }, { kind: 'refund', amountCents: 10000 }]);
  await expect.poll(() => papeles().filter((papel) => papel === 'Pedido 5 (cocina)')).toHaveLength(2); // la orden y «CANCELADO»
});

test('dos cancelaciones a la vez devuelven una sola; repetir la aceptada responde lo mismo sin otro papel', async () => {
  const id = await guardar({ customerName: 'Pedro' });
  const payment = pago('cash', 10000);
  await cobrar(id, payment, false);
  const peticion = () => ({ id, reason: 'Error al capturar', refunds: [{ id: crypto.randomUUID(), paymentId: payment.id, method: 'cash' }] });
  const pair = [peticion(), peticion()] as const;
  const answers = await Promise.all(pair.map((request) => invoke(page, 'orders.cancel', request))) as Array<{ ok: boolean }>;
  expect(answers.filter(({ ok }) => ok)).toHaveLength(1);
  expect(answers.find(({ ok }) => !ok)).toMatchObject({ error: { code: 'CONFLICTO' } });
  const accepted = pair[answers.findIndex(({ ok }) => ok)]!;
  await expect.poll(() => papeles().filter((papel) => papel === 'Pedido 6 (cocina)')).toHaveLength(2);
  const before = papeles();
  expect(await invoke(page, 'orders.cancel', accepted)).toMatchObject({ ok: true, data: { papers: 'none', cashCents: 10000 } });
  expect((await leer(id)).payments.filter(({ kind }) => kind === 'refund')).toHaveLength(1);
  expect(papeles()).toEqual(before);
});

test('con la impresora atorada no se ofrece ningún botón de cocina; al volver salen la orden y «CANCELADO», en ese orden', async () => {
  impresora('atorada');
  const id = await guardar({ customerName: 'Sofía' });
  await renglon('Sofía').click();
  const pedido = detalle('Sofía');
  await expect(pedido.getByText('La orden de cocina está en espera de la impresora.')).toBeVisible();
  await expect(pedido.getByRole('button', { name: 'Mandar a cocina' })).toHaveCount(0);
  await pedido.getByRole('button', { name: 'Imprimir' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Imprimir cuenta']);
  await page.keyboard.press('Escape');
  const before = papeles().length;
  expect(await invoke(page, 'orders.cancel', { id, reason: 'Error al capturar', refunds: [] })).toMatchObject({ ok: true, data: { papers: 'queued' } });
  await expect(renglon('Sofía')).toHaveCount(0);
  impresora('lista');
  await expect.poll(() => papeles().slice(before), { timeout: 30_000 }).toEqual(['Pedido 7 (cocina)']);
});
