// E2e de la E4a: las ventas de un día, la búsqueda, reimprimir el ticket y cancelar un pedido cerrado de otro día con la caja
// cerrada. Van en serie sobre una sola carpeta de datos, con la impresora simulada.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirCaja, crearPrimerAdmin, entrar, esperarVenta, intentarEntrar, invoke, launch, salir } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const ANA = { name: 'Ana', temporal: 'temporal-ana', password: 'clave-de-ana' };
const FAKE = 'Simulada';

let dataDir: string;
let app: ElectronApplication | null = null;
let page: Page;
let pizza: string;

test.describe.configure({ mode: 'serial' });

interface Ok<T> { ok: true; data: T }
const pestana = (name: string) => page.getByRole('button', { name, exact: true });
const lista = () => page.getByRole('region', { name: 'Ventas', exact: true });
const grupo = (name: string) => lista().getByRole('region', { name, exact: true });
const dinero = (metodo: string) => grupo('Dinero del día').getByRole('row', { name: new RegExp(`^${metodo}`) });
const detalle = (name: string) => page.getByRole('region', { name, exact: true });
const buscar = () => page.getByLabel('Buscar en todos los días');
const imprimir = async (name: string, papel: string) => {
  await detalle(name).getByRole('button', { name: 'Imprimir' }).click();
  await page.getByRole('menuitem', { name: papel }).click();
};
/** El texto de cada trabajo que recibió la impresora simulada, en orden. */
const trabajos = (): string[] => {
  const dir = join(dataDir, 'impresiones');
  return readdirSync(dir).sort().map((file) => readFileSync(join(dir, file), 'utf8'));
};
const cobrado = async (customerName: string, method: string): Promise<string> => {
  const id = crypto.randomUUID();
  expect(await invoke(page, 'orders.charge', {
    order: { id, serviceType: 'pickup', customerName, items: [{ productId: pizza, quantity: 1, modifierIds: [] }] },
    payments: [{ id: crypto.randomUUID(), method, amountCents: 18000 }], paysInFull: true, printTicket: true,
  })).toMatchObject({ ok: true });
  return id;
};

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-ventas-'));
  process.env['POS_FAKE_PRINTER'] = FAKE;
  ({ app, page } = await launch(dataDir));
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
  await abrirCaja(page, 50_000);
  await invoke(page, 'printer.select', { printer: FAKE });
  const category = (await invoke(page, 'catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' })) as Ok<{ id: string }>;
  const saved = (await invoke(page, 'catalog.saveProduct', {
    categoryId: category.data.id, name: 'Pizza', priceCents: 18000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
  })) as Ok<{ product: { id: string } }>;
  pizza = saved.data.product.id;
  await invoke(page, 'users.create', { name: ANA.name, role: 'personal', password: ANA.temporal, permissions: ['comanda.crear', 'venta.cobrar'] });
  const beto = await cobrado('Beto', 'card');
  await expect.poll(trabajos).toHaveLength(1);
  await app.close();

  // El de Beto pasa a ser de ayer: la caja no deja cambiar la hora de un pedido. Es la base de esta prueba, en su carpeta temporal.
  const db = new DatabaseSync(join(dataDir, 'datos', 'caja.db'));
  const { created_at: createdAt, business_date: date } = db.prepare('SELECT created_at, business_date FROM orders WHERE id = ?').get(beto) as { created_at: string; business_date: string };
  const ayer = new Date(Date.parse(createdAt) - 86_400_000).toISOString();
  const fecha = new Date(Date.parse(`${date}T00:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10);
  db.prepare('UPDATE orders SET created_at = ?, business_date = ? WHERE id = ?').run(ayer, fecha, beto);
  db.prepare('UPDATE payments SET created_at = ? WHERE order_id = ?').run(ayer, beto);
  db.close();

  ({ app, page } = await launch(dataDir));
  await entrar(page, ADMIN.name, ADMIN.password);
  await cobrado('Laura', 'cash');
  expect(await invoke(page, 'orders.save', { id: crypto.randomUUID(), serviceType: 'dine_in', customerName: 'Mesa 3', items: [{ productId: pizza, quantity: 1, modifierIds: [] }] })).toMatchObject({ ok: true });
  await expect.poll(trabajos).toHaveLength(3);
});

test.afterAll(async () => {
  delete process.env['POS_FAKE_PRINTER'];
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('hoy y ayer: cada día con sus pedidos y su dinero', async () => {
  await pestana('Ventas').click();
  await expect(grupo('Pedidos del día').getByRole('button')).toHaveCount(2);
  await expect(grupo('Pedidos del día').getByRole('button', { name: /^Mesa 3.*Por cobrar.*Resta/ })).toBeVisible();
  await expect(grupo('Pedidos del día').getByRole('button', { name: /^Laura.*Pagado.*Total/ })).toBeVisible();
  await expect(dinero('Efectivo')).toContainText('$180.00$0.00$180.00');
  await expect(dinero('Total')).toContainText('$180.00$0.00$180.00');
  await expect(page.getByRole('button', { name: 'Día siguiente' })).toBeDisabled();

  await page.getByRole('button', { name: 'Día anterior' }).click();
  await expect(grupo('Pedidos del día').getByRole('button')).toHaveCount(1);
  await expect(grupo('Pedidos del día').getByRole('button', { name: /^Beto/ })).toBeVisible();
  await expect(dinero('Tarjeta')).toContainText('$180.00$0.00$180.00');
  await expect(dinero('Efectivo')).toContainText('$0.00$0.00$0.00');
  await page.getByRole('button', { name: 'Hoy', exact: true }).click();
  await expect(grupo('Pedidos del día').getByRole('button')).toHaveCount(2);

  await page.getByLabel('Día', { exact: true }).fill('2020-01-15');
  await expect(lista().getByText('No hay pedidos de este día.')).toBeVisible();
  await expect(grupo('Dinero del día')).toContainText('mié 15 ene 2020');
  await page.getByRole('button', { name: 'Hoy', exact: true }).click();
});

test('la búsqueda mira todos los días, y el de otro día dice su fecha', async () => {
  await buscar().fill('BETO');
  await expect(grupo('De todos los días').getByRole('button', { name: /^Beto.*Pedido 1 · \p{L}+ \d+ \p{L}+/u })).toBeVisible();
  await expect(grupo('Dinero del día')).toHaveCount(0);
  await buscar().fill('nadie');
  await expect(lista().getByText('No hay pedidos con «nadie».')).toBeVisible();
  await buscar().fill('');
  await expect(grupo('Pedidos del día').getByRole('button')).toHaveCount(2);
});

test('reimprimir el ticket: «REIMPRESIÓN», sin cocina y sin cajón', async () => {
  await grupo('Pedidos del día').getByRole('button', { name: /^Laura/ }).click();
  await expect(detalle('Laura').getByRole('region', { name: 'Pagos' })).toContainText(/Pago en efectivoHoy, .* · Cobró Ivan\s*En la caja abierta\$180\.00/);
  await expect(detalle('Laura').getByRole('region', { name: 'Papeles' }).getByRole('listitem')).toHaveCount(2);
  const antes = trabajos().length;
  await imprimir('Laura', 'Reimprimir ticket');
  await expect(page.getByText(/^Se mandó a imprimir otra vez el ticket del pedido \d+\.$/)).toBeVisible();
  await expect.poll(() => trabajos().length).toBe(antes + 1);
  const papel = trabajos().at(-1)!;
  expect(papel).toContain('REIMPRESIÓN');
  expect(papel).toContain('Laura');
  expect(papel).not.toMatch(/ORDEN DE COCINA|\[CAJÓN\]/);
  await expect(detalle('Laura').getByText('Ticket, reimpresión')).toBeVisible();
});

test('cancelar uno cerrado de ayer con la caja cerrada: ofrece abrirla, devuelve hoy y cocina recibe la fecha', async () => {
  const { data } = (await invoke(page, 'cash.status')) as Ok<{ id: string }>;
  await invoke(page, 'cash.count', { id: data.id });
  expect(await invoke(page, 'cash.close', { id: data.id, countedCents: 68_000 })).toMatchObject({ ok: true, data: { differenceCents: 0 } });
  const foto = await invoke(page, 'cash.historyDetail', { id: data.id });

  await buscar().fill('beto');
  await grupo('De todos los días').getByRole('button', { name: /^Beto/ }).click();
  await expect(detalle('Beto').getByRole('region', { name: 'Pagos' })).toContainText('Corte cerrado: hoy');
  await detalle('Beto').getByRole('button', { name: 'Cancelar pedido' }).click();
  const apertura = page.getByRole('dialog', { name: '¿Con cuánto efectivo abres la caja?' });
  await expect(apertura.getByLabel('Fondo inicial')).toBeFocused();
  await page.keyboard.type('300');
  await page.keyboard.press('Enter');
  const cancelar = page.getByRole('dialog', { name: 'Cancelar el pedido 1' });
  await cancelar.getByText('Efectivo', { exact: true }).click();
  await cancelar.getByText('Lo pidió el cliente').click();
  await cancelar.getByRole('button', { name: 'Cancelar pedido' }).dblclick(); // dos toques: una sola cancelación
  await expect(page.getByText('Pedido 1: cancelado. Saca $180.00 del cajón.')).toBeVisible();
  await expect(detalle('Beto')).toContainText(/Cancelado: hoy, .* · Lo pidió el cliente/);
  await expect(detalle('Beto').getByRole('button', { name: 'Cancelar pedido' })).toHaveCount(0);
  await expect.poll(() => trabajos().at(-1)).toMatch(/CANCELADO[^]*FOLIO 1[^]*PEDIDO DEL\s+\S+ \d+ \S+ \d{4}/);

  await buscar().fill('');
  await expect(grupo('De otro día, con pagos de este').getByRole('button', { name: /^Beto.*Cancelado/ })).toBeVisible();
  await expect(dinero('Efectivo')).toContainText('$180.00−$180.00$0.00');
  expect(await invoke(page, 'cash.historyDetail', { id: data.id })).toEqual(foto);
  expect(await invoke(page, 'cash.cut')).toMatchObject({ ok: true, data: { cut: { expectedCents: 12_000 } } });
});

test('uno abierto se trabaja en Comandas', async () => {
  await grupo('Pedidos del día').getByRole('button', { name: /^Mesa 3/ }).click();
  await expect(detalle('Mesa 3').getByRole('button', { name: 'Cancelar pedido' })).toHaveCount(0);
  await detalle('Mesa 3').getByRole('button', { name: 'Ver en Comandas' }).click();
  await expect(page.getByRole('region', { name: 'Pedidos abiertos' })).toBeVisible();
  await expect(detalle('Mesa 3').getByRole('button', { name: 'Cobrar $180.00' })).toBeVisible();
});

test('sin venta.verDelDia no hay pestaña ni canal', async () => {
  await salir(page);
  await intentarEntrar(page, ANA.name, ANA.temporal);
  await page.getByLabel('Contraseña actual').fill(ANA.temporal);
  await page.getByLabel('Contraseña nueva', { exact: true }).fill(ANA.password);
  await page.getByLabel('Repite la contraseña nueva').fill(ANA.password);
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await esperarVenta(page, ANA.name);
  await expect(pestana('Venta')).toBeVisible();
  await expect(pestana('Ventas')).toHaveCount(0);
  expect(await invoke(page, 'history.day', { date: '2026-12-14' })).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
});
