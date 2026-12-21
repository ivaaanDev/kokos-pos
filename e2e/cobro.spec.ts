// E2e de la E1b: cobrar desde Venta con la impresora simulada, y la orden de cocina después de reiniciar con un trabajo
// atorado. El tiempo del cajón se prueba en printing.test.ts. Van en serie sobre una sola carpeta de datos.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirAjustes, abrirCaja, crearPrimerAdmin, entrar, invoke, launch, matarArbol } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const FAKE = 'Simulada';

let dataDir: string;
let app: ElectronApplication | null = null;
let page: Page;
let pizza: { id: string; categoryId: string };

test.describe.configure({ mode: 'serial' });

interface Ok<T> { ok: true; data: T }
const producto = (name: string) => page.getByRole('region', { name: 'Productos' }).getByRole('button', { name: new RegExp(`^${name}`) });
const pedido = () => page.getByRole('region', { name: 'Pedido' });
const cobro = () => page.getByRole('dialog', { name: 'Cobrar pedido' });
const resumen = () => cobro().getByRole('region', { name: 'Resumen' });
const boton = (name: string | RegExp) => cobro().getByRole('button', { name, exact: true });
const pagoCon = () => cobro().getByLabel('Pagó con');
const monto = () => cobro().getByLabel('Monto a cobrar');
/** React Aria pone el radio y la casilla debajo de su mosaico: se toca el texto, como lo hace una persona. */
const elegir = (name: string) => page.getByRole('dialog').getByText(name, { exact: true }).click();
const abrirCobro = async (total: string) => {
  await pedido().getByRole('button', { name: `Cobrar ${total}` }).click();
  await expect(cobro()).toBeVisible();
};
/** Lo que pasó por la impresora simulada. */
const papeles = () => [...readFileSync(join(dataDir, 'logs', 'main.log'), 'utf8').matchAll(/\[impresión\] (Pedido \d+ \([^)]*\)) resultado=printed/g)].map((m) => m[1]);
const venta = async () => ((await invoke(page, 'sale.get')) as Ok<{ draft: { id: string } | null; lastFolio: number | null }>).data;
const impresora = (estado: 'lista' | 'atorada') => writeFileSync(join(dataDir, 'impresora-simulada.txt'), estado);
const guardarPizza = (priceCents: number) => invoke(page, 'catalog.saveProduct', {
  ...pizza, name: 'Pizza', priceCents, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
});
const peticion = (extra: object = {}) => ({
  order: { id: crypto.randomUUID(), serviceType: 'pickup', items: [{ productId: pizza.id, quantity: 1, modifierIds: [] }] },
  payments: [{ id: crypto.randomUUID(), method: 'cash', amountCents: 41000, receivedCents: 50000 }], paysInFull: true, printTicket: true, ...extra,
});

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-cobro-'));
  process.env['POS_FAKE_PRINTER'] = FAKE;
  ({ app, page } = await launch(dataDir));
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
  await abrirCaja(page);
  await invoke(page, 'printer.select', { printer: FAKE });
  const category = (await invoke(page, 'catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' })) as Ok<{ id: string }>;
  const nuevo = { categoryId: category.data.id, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0 };
  const saved = (await invoke(page, 'catalog.saveProduct', { ...nuevo, name: 'Pizza', priceCents: 41000 })) as Ok<{ product: { id: string } }>;
  pizza = { id: saved.data.product.id, categoryId: category.data.id };
  await invoke(page, 'catalog.saveProduct', { ...nuevo, name: 'Cortesía', priceCents: 0 });
  await page.getByRole('button', { name: 'Ajustes' }).click(); // Venta lee el catálogo al entrar
  await page.getByRole('button', { name: 'Venta', exact: true }).click();
});

test.afterAll(async () => {
  delete process.env['POS_FAKE_PRINTER'];
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('efectivo, solo con el teclado: «500» reemplaza a «$410.00», y dos Enter cobran una vez', async () => {
  await producto('Pizza').click();
  await abrirCobro('$410.00');
  await expect(pagoCon()).toBeFocused();
  await expect(pagoCon()).toHaveValue('$410.00');
  await page.keyboard.type('400');
  await expect(cobro().getByText('No alcanza: son $410.00.')).toBeVisible();
  await page.keyboard.press('Enter'); // no es válido: no cobra
  await expect(cobro()).toBeVisible();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('500');
  await expect(pagoCon()).toHaveValue('500');
  await expect(resumen()).toContainText('Cambio$90.00');

  await pagoCon().evaluate((input) => {
    // Los dos en el mismo instante: el segundo llega antes de que la ventana alcance a bloquearse.
    for (let n = 0; n < 2; n++) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  await expect(cobro()).toHaveCount(0);
  await expect(page.getByText('Pedido 1 cobrado.')).toBeVisible();
  await expect(pedido().getByRole('status').first()).toHaveText('Cambio$90.00Toca un producto para el siguiente pedido');
  await expect.poll(papeles).toEqual(['Pedido 1 (ticket y cocina)']);
  expect(await venta()).toMatchObject({ lastFolio: 1 });

  await producto('Pizza').click();
  await expect(pedido().getByText('Cambio')).toHaveCount(0);
});

test('al entrar a «Pagó con», con un clic o abriendo el cobro, lo tecleado reemplaza lo que había', async () => {
  await abrirCobro('$410.00');
  await page.keyboard.type('500');
  await expect(pagoCon()).toHaveValue('500');
  await monto().click();
  await expect(pagoCon()).toHaveValue('$500.00');
  await pagoCon().click();
  await page.keyboard.type('1000');
  await expect(pagoCon()).toHaveValue('1000');
  await expect(resumen()).toContainText('Cambio$590.00');
  await cobro().getByRole('radio', { name: 'Exacto' }).click();
  await expect(pagoCon()).toHaveValue('$410.00');
  await boton('Volver').click();
});

test('tarjeta por más del saldo: dice el tope y no deja cobrar', async () => {
  await abrirCobro('$410.00');
  await elegir('Tarjeta');
  await expect(pagoCon()).toHaveCount(0);
  await monto().fill('500');
  await expect(cobro().getByText('Con tarjeta, máximo $410.00. Baja el monto o agrega otro pago.')).toBeVisible();
  await expect(resumen()).toContainText('Sobra$90.00');
  await expect(boton('Cobrar')).toBeDisabled();
  await cobro().getByText('Efectivo', { exact: true }).click(); // con el campo enfocado: perder el foco no deshace el cambio
  await expect(pagoCon()).toBeFocused();
  await expect(monto()).toHaveValue('$500.00');
  await boton('Volver').click();
});

test('pago mixto: los dos se registran juntos', async () => {
  await abrirCobro('$410.00');
  await boton('Agregar otro pago').click();
  await expect(cobro().getByText('Primero baja el monto de este pago.')).toBeVisible();
  await monto().fill('200');
  await pagoCon().fill('500');
  await boton('Agregar otro pago').click();
  const agregados = cobro().getByRole('group', { name: 'Pagos agregados' });
  await expect(agregados).toContainText('Pagó con $500.00 · cambio $300.00');
  await expect(monto()).toHaveValue('$210.00');
  await expect(monto()).toBeFocused();
  await expect(boton('Agregar otro pago')).toHaveCount(0);

  await boton('Quitar pago: Efectivo $200.00').click();
  await expect(monto()).toHaveValue('$410.00');
  await monto().fill('210');
  await boton('Agregar otro pago').click();
  await expect(pagoCon()).toBeFocused();
  await page.keyboard.type('500');
  await expect(resumen()).toContainText('Cambio$300.00');
  await elegir('Imprimir ticket');
  await boton('Cobrar $410.00').click();
  await expect(page.getByText('Pedido 2 cobrado.')).toBeVisible();
  await expect.poll(papeles).toEqual(['Pedido 1 (ticket y cocina)', 'Pedido 2 (cocina)']);
});

test('si el precio cambió con el cobro abierto, no cobra: enseña el total nuevo y se puede cobrar ese', async () => {
  await producto('Pizza').click();
  await abrirCobro('$410.00');
  expect(await guardarPizza(43000)).toMatchObject({ ok: true });
  await page.keyboard.type('500');
  await page.keyboard.press('Enter');
  await expect(cobro().getByText('El total cambió: ahora es $430.00. Revisa el pago.')).toBeVisible();
  expect((await venta()).lastFolio).toBe(2);
  await expect(resumen()).toContainText('Total$430.00');
  await expect(resumen()).toContainText('Cambio$70.00');
  await expect(pagoCon()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Pedido 3 cobrado.')).toBeVisible();
  await guardarPizza(41000);
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('button', { name: 'Venta', exact: true }).click();
});

test('el mínimo de anticipo se cambia en Ajustes; un encargo con menos avisa y se cobra', async () => {
  await abrirAjustes(page, 'Anticipo mínimo');
  const ajuste = page.getByRole('dialog', { name: 'Anticipo mínimo' });
  await expect(ajuste.getByLabel('Mínimo de un encargo')).toHaveValue('$100.00');
  await ajuste.getByLabel('Mínimo de un encargo').fill('150');
  await ajuste.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Anticipo mínimo: $150.00.')).toBeVisible();

  await page.getByRole('button', { name: 'Venta', exact: true }).click();
  await producto('Pizza').click();
  await pedido().getByRole('button', { name: /Pasa a recoger/ }).click();
  const datos = page.getByRole('dialog', { name: 'Datos del pedido' });
  await elegir('Para después');
  await datos.getByLabel('Fecha de entrega').fill('2099-12-19');
  await datos.getByLabel('Hora', { exact: true }).fill('14:00');
  await datos.getByRole('button', { name: 'Guardar' }).click();

  await abrirCobro('$410.00');
  await expect(resumen()).toContainText('Encargo: sáb 19 dic 2099, 2:00 p. m.');
  await cobro().getByRole('radio', { name: 'Mínimo $150.00' }).click();
  await expect(monto()).toHaveValue('$150.00');
  await expect(cobro().getByText(/Menos del mínimo/)).toHaveCount(0);
  await monto().fill('100');
  await expect(cobro().getByText('Menos del mínimo de $150.00. Puedes cobrarlo; queda registrado.')).toBeVisible();
  await elegir('Imprimir ticket');
  await boton('Cobrar $100.00').click();
  await expect(page.getByText('Encargo 4 guardado con $100.00. Resta $310.00.')).toBeVisible();
  // Sin papeles, pero entró efectivo: el cajón abre.
  await expect.poll(papeles).toEqual(['Pedido 1 (ticket y cocina)', 'Pedido 2 (cocina)', 'Pedido 3 (ticket y cocina)', 'Pedido 4 (cajón)']);
});

test('un pedido de $0.00 no se cobra: se guarda', async () => {
  await producto('Cortesía').click();
  await expect(pedido().getByRole('button', { name: 'Cobrar $0.00' })).toBeDisabled();
  await pedido().getByRole('button', { name: 'Guardar comanda' }).click();
  await expect(page.getByText('Pedido 5 guardado.')).toBeVisible();
  await expect.poll(papeles).toContain('Pedido 5 (cocina)');
});

test('repetir la misma petición no duplica nada, y un importe calculado por la ventana se rechaza', async () => {
  const request = peticion();
  const data = { folio: 6, missingDepositCents: null, balanceCents: 0, changeCents: 9000 };
  expect(await invoke(page, 'orders.charge', request)).toEqual({ ok: true, data: { ...data, papers: 'queued' } });
  expect(await invoke(page, 'orders.charge', request)).toEqual({ ok: true, data: { ...data, papers: 'none' } });
  expect(await invoke(page, 'orders.charge', { ...request, payments: peticion().payments })).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
  expect(await invoke(page, 'orders.charge', peticion({ totalCents: 41000 }))).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
  await expect.poll(papeles).toContain('Pedido 6 (ticket y cocina)');
  expect(papeles().filter((papel) => papel?.startsWith('Pedido 6 '))).toHaveLength(1);

  // Ya salió: solo se reimprime. El encargo que nunca la sacó, solo se manda; el de tarjeta y sin ticket no manda nada.
  expect(await invoke(page, 'orders.sendKitchen', { id: request.order.id })).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
  expect(await invoke(page, 'orders.reprintKitchen', { id: request.order.id })).toEqual({ ok: true, data: null });
  await expect.poll(papeles).toContain('Pedido 6 (cocina)');
  const encargo = peticion({ payments: [{ id: crypto.randomUUID(), method: 'card', amountCents: 41000 }], printTicket: false });
  Object.assign(encargo.order, { scheduledFor: '2099-12-19T20:00:00.000Z' });
  expect(await invoke(page, 'orders.charge', encargo)).toMatchObject({ ok: true, data: { folio: 7, papers: 'none', changeCents: null } });
  expect(await invoke(page, 'orders.reprintKitchen', { id: encargo.order.id })).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
  expect(await invoke(page, 'orders.sendKitchen', { id: encargo.order.id })).toEqual({ ok: true, data: null });
  await expect.poll(papeles).toContain('Pedido 7 (cocina)');
});

test('se mata la app con un trabajo atorado: al reabrir, la cocina cuenta como que salió y la que esperaba no', async () => {
  impresora('atorada');
  const atorado = peticion();
  const enEspera = peticion();
  expect(await invoke(page, 'orders.charge', atorado)).toMatchObject({ ok: true, data: { folio: 8, papers: 'queued' } });
  expect(await invoke(page, 'orders.charge', enEspera)).toMatchObject({ ok: true, data: { folio: 9, papers: 'queued' } });
  await expect(page.getByText(/No ha salido: Pedido 8 \(ticket y cocina\)\. En espera: Pedido 9 \(ticket y cocina\)\./)).toBeVisible();
  for (const channel of ['orders.sendKitchen', 'orders.reprintKitchen']) {
    for (const { order } of [atorado, enEspera]) expect(await invoke(page, channel, { id: order.id }), channel).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
  }

  await matarArbol(app!);
  app = null;
  impresora('lista'); // y la cola de Windows ya no lo tiene
  ({ app, page } = await launch(dataDir));
  await entrar(page, ADMIN.name, ADMIN.password);
  await expect(page.getByText('Impresora conectada')).toBeVisible();

  expect(await invoke(page, 'orders.sendKitchen', { id: atorado.order.id })).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
  expect(await invoke(page, 'orders.reprintKitchen', { id: atorado.order.id })).toEqual({ ok: true, data: null });
  expect(await invoke(page, 'orders.reprintKitchen', { id: enEspera.order.id })).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
  expect(await invoke(page, 'orders.sendKitchen', { id: enEspera.order.id })).toEqual({ ok: true, data: null });
  await expect.poll(papeles).toEqual(expect.arrayContaining(['Pedido 8 (cocina)', 'Pedido 9 (cocina)']));
});
