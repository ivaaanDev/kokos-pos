// E2e de la E3a: abrir la caja al cobrar, entradas y salidas con cajón, las cuentas en Corte y lo que no ve quien hace corte
// ciego. Van en serie sobre una sola carpeta de datos. El cierre llega en la E3b.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearPrimerAdmin, entrar, esperarVenta, intentarEntrar, invoke, launch, matarArbol, salir } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const ANA = { name: 'Ana', temporal: 'temporal-ana', password: 'clave-de-ana' };
const FAKE = 'Simulada';
const CERRADA = { ok: false, error: { code: 'CONFLICTO', message: 'La caja está cerrada. Ábrela para continuar.' } };

let dataDir: string;
let app: ElectronApplication | null = null;
let page: Page;
let pizza: string;

test.describe.configure({ mode: 'serial' });

interface Ok<T> { ok: true; data: T }
const pestana = (name: string) => page.getByRole('button', { name, exact: true });
const pedido = () => page.getByRole('region', { name: 'Pedido' });
const apertura = () => page.getByRole('dialog', { name: '¿Con cuánto efectivo abres la caja?' });
const dialogo = (name: string) => page.getByRole('dialog', { name });
const tarjeta = (name: string) => page.getByRole('region', { name, exact: true });
const main = () => page.getByRole('main');
/** Lo que se mandó a la impresora simulada, en orden: «fondo-inicial», «pedido-1»… y si abrió el cajón. */
const trabajos = () => {
  const dir = join(dataDir, 'impresiones');
  return readdirSync(dir).sort().map((file) => `${file.replace(/^\d+-|\.txt$/g, '')}${readFileSync(join(dir, file), 'utf8').includes('[CAJÓN]') ? ' cajón' : ''}`);
};
const guardar = async (extra: object = {}): Promise<string> => {
  const id = crypto.randomUUID();
  expect(await invoke(page, 'orders.save', { id, serviceType: 'pickup', items: [{ productId: pizza, quantity: 1, modifierIds: [] }], ...extra })).toMatchObject({ ok: true });
  return id;
};
const abiertos = async () => ((await invoke(page, 'orders.list')) as Ok<unknown[]>).data.length;

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-caja-'));
  process.env['POS_FAKE_PRINTER'] = FAKE;
  ({ app, page } = await launch(dataDir));
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
  await invoke(page, 'printer.select', { printer: FAKE });
  const category = (await invoke(page, 'catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' })) as Ok<{ id: string }>;
  const saved = (await invoke(page, 'catalog.saveProduct', {
    categoryId: category.data.id, name: 'Pizza', priceCents: 18000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
  })) as Ok<{ product: { id: string } }>;
  pizza = saved.data.product.id;
  expect(await invoke(page, 'users.create', { name: ANA.name, role: 'personal', password: ANA.temporal, permissions: ['comanda.crear', 'venta.cobrar', 'caja.salida'] }))
    .toMatchObject({ ok: true });
  await salir(page);
});

test.afterAll(async () => {
  delete process.env['POS_FAKE_PRINTER'];
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('con la caja cerrada se toman pedidos, pero nadie cobra; sin caja.abrir, pide ayuda', async () => {
  await intentarEntrar(page, ANA.name, ANA.temporal);
  await page.getByLabel('Contraseña actual').fill(ANA.temporal);
  await page.getByLabel('Contraseña nueva', { exact: true }).fill(ANA.password);
  await page.getByLabel('Repite la contraseña nueva').fill(ANA.password);
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await esperarVenta(page, ANA.name);

  const mesa = await guardar({ serviceType: 'dine_in', customerName: 'Mesa 3' });
  const payments = [{ id: crypto.randomUUID(), method: 'card', amountCents: 18000 }];
  expect(await invoke(page, 'orders.charge', {
    order: { id: crypto.randomUUID(), serviceType: 'pickup', items: [{ productId: pizza, quantity: 1, modifierIds: [] }] }, payments, paysInFull: true, printTicket: true,
  })).toEqual(CERRADA);
  expect(await invoke(page, 'orders.collect', { id: mesa, payments, paysInFull: true, markDelivered: false, printTicket: true })).toEqual(CERRADA);
  expect(await abiertos()).toBe(1);

  await page.getByRole('region', { name: 'Productos' }).getByRole('button', { name: /^Pizza/ }).click();
  await pedido().getByRole('button', { name: 'Cobrar $180.00' }).click();
  await expect(dialogo('La caja está cerrada')).toContainText('Pide a alguien con permiso que la abra.');
  await dialogo('La caja está cerrada').getByRole('button', { name: 'Volver' }).click();
  expect(await invoke(page, 'cash.open', { id: crypto.randomUUID(), openingCents: 0 })).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
  await salir(page);
});

test('«Cobrar» ofrece abrirla ahí mismo y sigue al cobro con el mismo pedido', async () => {
  await entrar(page, ADMIN.name, ADMIN.password);
  await pedido().getByRole('button', { name: 'Cobrar $180.00' }).click(); // el que dejó Ana
  await expect(apertura().getByLabel('Fondo inicial')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(apertura().getByText('Escribe cuánto hay, por ejemplo 500. Si no hay nada, escribe 0.')).toBeVisible();
  await page.keyboard.type('500');
  await page.keyboard.press('Enter');
  await expect(apertura()).toHaveCount(0);
  const cobro = dialogo('Cobrar pedido');
  await expect(cobro.getByLabel('Pagó con')).toBeFocused();
  await page.keyboard.type('200');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Pedido 2 cobrado.')).toBeVisible();
  await expect(page.getByText('Caja abierta con $500.00.')).toBeVisible();
  await expect.poll(trabajos).toEqual(['pedido-1', 'fondo-inicial cajón', 'pedido-2 cajón']);
});

test('Corte enseña las cuentas; una salida y una entrada las mueven y abren el cajón', async () => {
  await pestana('Corte').click();
  await expect(tarjeta('Cobrado hoy')).toContainText('Efectivo$180.00');
  await expect(tarjeta('Efectivo en el cajón')).toContainText('Esperado$680.00');
  await expect(tarjeta('Por cobrar')).toContainText('1 pedido con saldo. No es ingreso: pasa a la siguiente caja.$180.00');

  await page.getByRole('button', { name: 'Registrar salida' }).click();
  const salida = dialogo('Registrar salida');
  await salida.getByRole('button', { name: 'Sacar' }).click();
  await expect(salida.getByText('Escribe el motivo.')).toBeVisible();
  await salida.getByLabel('Monto').fill('3500');
  await salida.getByLabel('Motivo').fill('Gas');
  await salida.getByRole('button', { name: 'Sacar $3,500.00' }).click();
  await expect(salida.getByText('No hay tanto efectivo registrado en la caja: debe haber $680.00. Si alguien puso dinero, registra primero una entrada.')).toBeVisible();
  await salida.getByLabel('Monto').fill('350');
  await salida.getByRole('button', { name: 'Sacar $350.00' }).click();
  await expect(page.getByText('Salida de $350.00 registrada.')).toBeVisible();

  await page.getByRole('button', { name: 'Registrar entrada' }).click();
  const entrada = dialogo('Registrar entrada');
  await entrada.getByLabel('Monto').fill('200');
  await entrada.getByLabel('Motivo').fill('Cambio');
  await entrada.getByRole('button', { name: 'Meter $200.00' }).click();

  await expect(tarjeta('Efectivo en el cajón')).toContainText('Entradas$200.00Salidas−$350.00Esperado$530.00');
  await expect(main().getByRole('listitem')).toHaveText([/^Cambio.*Entrada.*Ivan.*\$200\.00$/, /^Gas.*Gasto.*Ivan.*−\$350\.00$/]);
  await expect.poll(trabajos).toEqual(['pedido-1', 'fondo-inicial cajón', 'pedido-2 cajón', 'salida-de-efectivo cajón', 'entrada-de-efectivo cajón']);

  const repetida = { id: crypto.randomUUID(), amountCents: 1000, kind: 'sueldo', reason: 'Propina' };
  expect(await invoke(page, 'cash.moveOut', repetida)).toEqual({ ok: true, data: { drawer: 'queued' } });
  expect(await invoke(page, 'cash.moveOut', repetida)).toEqual({ ok: true, data: { drawer: 'none' } });
  expect(await invoke(page, 'cash.moveOut', { ...repetida, amountCents: 2000 })).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
  await expect(tarjeta('Efectivo en el cajón')).toContainText('Esperado$520.00'); // la pantalla se entera sola
  await expect.poll(() => trabajos().length).toBe(6);
});

test('cancelar con reembolso dice que se resta del corte, y las cuentas bajan', async () => {
  const id = await guardar({ customerName: 'Laura', scheduledFor: '2099-12-19T20:30:00.000Z' });
  expect(await invoke(page, 'orders.collect', { id, payments: [{ id: crypto.randomUUID(), method: 'card', amountCents: 10000 }], paysInFull: false, markDelivered: false, printTicket: false }))
    .toMatchObject({ ok: true });
  await expect(tarjeta('Cobrado hoy')).toContainText('Tarjeta$100.00');
  await page.getByRole('button', { name: 'Ver pedidos' }).click();
  await page.getByRole('region', { name: 'Pedidos abiertos' }).getByRole('button', { name: /^Laura/ }).click();
  await tarjeta('Laura').getByRole('button', { name: /^Cancelar/ }).click();
  const cancelar = dialogo('Cancelar el encargo de Laura');
  await expect(cancelar.getByText('Se restan del corte de hoy.')).toBeVisible();
  await cancelar.getByText('Del cajón', { exact: true }).click();
  await cancelar.getByText('Lo pidió el cliente', { exact: true }).click();
  await cancelar.getByRole('button', { name: 'Cancelar encargo' }).click();
  await expect(cancelar).toHaveCount(0);
  await pestana('Corte').click();
  await expect(tarjeta('Cobrado hoy')).toContainText('Tarjeta$100.00Transferencia$0.00Reembolsos−$100.00Total$180.00');
  await expect(tarjeta('Efectivo en el cajón')).toContainText('Reembolsos en efectivo−$100.00');
  await expect(tarjeta('Efectivo en el cajón')).toContainText('Esperado$420.00');
});

test('sin caja.verEsperado no sale ningún importe, ni por el canal ni en el error', async () => {
  await salir(page);
  await entrar(page, ANA.name, ANA.password);
  await pestana('Corte').click();
  await expect(tarjeta('Por cobrar')).toContainText('1 pedido con saldo.');
  await expect(main()).not.toContainText('$');
  await expect(page.getByRole('button', { name: 'Registrar entrada' })).toHaveCount(0);
  expect(await invoke(page, 'cash.cut')).toEqual({ ok: true, data: { cut: null, receivables: { count: 1, amountCents: null } } });
  const respuesta = await invoke(page, 'cash.moveOut', { id: crypto.randomUUID(), amountCents: 900000, kind: 'retiro', reason: 'x' });
  expect(respuesta).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
  expect(JSON.stringify(respuesta)).not.toMatch(/\d/);
  await salir(page);
});

test('tras un cierre brusco, la caja sigue abierta con sus cuentas', async () => {
  await matarArbol(app!);
  app = null;
  ({ app, page } = await launch(dataDir));
  await entrar(page, ADMIN.name, ADMIN.password);
  await pestana('Corte').click();
  await expect(page.getByText(/La abrió Ivan a las? /)).toBeVisible();
  await expect(tarjeta('Efectivo en el cajón')).toContainText('Esperado$420.00');
});
