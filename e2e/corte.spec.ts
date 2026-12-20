// E2e de la E3b: contar, cerrar el corte y los anteriores, con la impresora simulada. También el corte ciego y un cierre brusco
// después de cortar. Van en serie sobre una sola carpeta de datos.

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirCaja, crearPrimerAdmin, entrar, esperarVenta, intentarEntrar, invoke, launch, matarArbol, salir } from './helpers';

const ADMIN = { name: 'Ivan', password: 'clave-de-ivan' };
const ANA = { name: 'Ana', temporal: 'temporal-ana', password: 'clave-de-ana' };
const FAKE = 'Simulada';

let dataDir: string;
let app: ElectronApplication | null = null;
let page: Page;
let pizza: string;
let encargo: string;

test.describe.configure({ mode: 'serial' });

interface Ok<T> { ok: true; data: T }
const pestana = (name: string) => page.getByRole('button', { name, exact: true });
const contar = () => page.getByRole('region', { name: 'Cuenta el efectivo' });
const tarjeta = (name: string) => page.getByRole('region', { name, exact: true });
const cerrar = () => page.getByRole('dialog', { name: '¿Cerrar el corte?' });
/** Los trabajos que recibió la impresora simulada, en orden, con su texto. */
const trabajos = () => {
  const dir = join(dataDir, 'impresiones');
  return readdirSync(dir).sort().map((file) => ({ name: file.replace(/^\d+-|\.txt$/g, ''), text: readFileSync(join(dir, file), 'utf8') }));
};
const nombres = () => trabajos().map(({ name, text }) => `${name.replace(/^corte-del-.*/, 'corte')}${text.includes('[CAJÓN]') ? ' cajón' : ''}`);
const respaldosDeCorte = () => readdirSync(join(dataDir, 'respaldos')).filter((file) => /^respaldo-.*-corte\.db$/.test(file));
const pedir = async (extra: object = {}): Promise<string> => {
  const id = crypto.randomUUID();
  expect(await invoke(page, 'orders.save', { id, serviceType: 'pickup', items: [{ productId: pizza, quantity: 1, modifierIds: [] }], ...extra })).toMatchObject({ ok: true });
  return id;
};
const cobrar = async (id: string, method: string): Promise<string> => {
  const payment = crypto.randomUUID();
  expect(await invoke(page, 'orders.collect', { id, payments: [{ id: payment, method, amountCents: 18000 }], paysInFull: true, markDelivered: false, printTicket: false })).toMatchObject({ ok: true });
  return payment;
};
let anticipo: string;

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-corte-'));
  process.env['POS_FAKE_PRINTER'] = FAKE;
  ({ app, page } = await launch(dataDir));
  await crearPrimerAdmin(page, ADMIN.name, ADMIN.password);
  await entrar(page, ADMIN.name, ADMIN.password);
  await abrirCaja(page, 50_000);
  const category = (await invoke(page, 'catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' })) as Ok<{ id: string }>;
  const saved = (await invoke(page, 'catalog.saveProduct', {
    categoryId: category.data.id, name: 'Pizza', priceCents: 18000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
  })) as Ok<{ product: { id: string } }>;
  pizza = saved.data.product.id;
  await invoke(page, 'users.create', { name: ANA.name, role: 'personal', password: ANA.temporal, permissions: ['comanda.crear', 'caja.abrir', 'caja.corte'] });
  await pedir({ serviceType: 'dine_in', customerName: 'Mesa 3' });
  encargo = await pedir({ customerName: 'Laura', scheduledFor: '2099-12-19T20:30:00.000Z' });
  anticipo = await cobrar(encargo, 'cash');
  await invoke(page, 'printer.select', { printer: FAKE }); // después de lo anterior: aquí solo importan los papeles del corte
});

test.afterAll(async () => {
  delete process.env['POS_FAKE_PRINTER'];
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('empezar a contar abre el cajón una sola vez, aunque se salga de la pantalla', async () => {
  await pestana('Corte').click();
  await expect(contar().getByLabel('Efectivo contado')).toHaveCount(0);
  await contar().getByRole('button', { name: 'Empezar a contar' }).click();
  await expect(contar().getByLabel('Efectivo contado')).toBeFocused();
  await expect.poll(nombres).toEqual(['contar-el-efectivo cajón']);
  await pestana('Venta').click();
  await pestana('Corte').click();
  await expect(contar().getByRole('button', { name: 'Empezar a contar' })).toHaveCount(0);
  const { data } = (await invoke(page, 'cash.status')) as Ok<{ id: string }>;
  expect(await invoke(page, 'cash.count', { id: data.id })).toEqual({ ok: true, data: { drawer: 'none' } });
});

test('dice cuánto falta, se confirma y sale un papel con firmas y sin cajón; se respalda', async () => {
  await contar().getByLabel('Efectivo contado').click();
  await page.keyboard.press('Enter');
  await expect(contar().getByText('Escribe cuánto contaste, por ejemplo 4060. Si no hay nada, escribe 0.')).toBeVisible();
  await page.keyboard.type('660');
  await expect(contar()).toContainText('Esperado$680.00Contado$660.00Faltan$20.00');
  await page.keyboard.press('Enter');
  await expect(cerrar()).toContainText('Esperado$680.00Contado$660.00DiferenciaFaltan $20.00');
  await cerrar().getByRole('button', { name: 'Volver' }).click();
  await contar().getByRole('button', { name: 'Cerrar corte' }).click();
  await cerrar().getByRole('button', { name: 'Cerrar corte' }).click();
  await expect(page.getByText('Corte cerrado. Faltan $20.00.')).toBeVisible();
  await expect(page.getByLabel('Fondo inicial')).toBeFocused();
  await expect(contar()).toHaveCount(0);
  await expect.poll(nombres).toEqual(['contar-el-efectivo cajón', 'corte']);
  const papel = trabajos()[1]!.text;
  for (const renglon of [/Esperado +\$680\.00/, /CONTADO +\$660\.00/, /FALTAN +\$20\.00/, /Mesa 3 +\$180\.00/, /_{32}\s+Entrega/, /_{32}\s+Recibe/]) expect(papel).toMatch(renglon);
  await expect.poll(respaldosDeCorte).toHaveLength(1);
});

test('un corte anterior no cambia al cancelar después lo que ya se cortó; reimprimir no abre el cajón', async () => {
  await abrirCaja(page, 30_000);
  expect(await invoke(page, 'orders.cancel', { id: encargo, reason: 'Lo pidió el cliente', refunds: [{ id: crypto.randomUUID(), paymentId: anticipo, method: 'cash' }] })).toMatchObject({ ok: true });
  await expect(tarjeta('Efectivo en el cajón')).toContainText('Reembolsos en efectivo−$180.00');
  await expect(tarjeta('Efectivo en el cajón')).toContainText('Esperado$120.00');

  await page.getByRole('button', { name: 'Cortes anteriores' }).click();
  await page.getByRole('button', { name: /Cerró Ivan a las? .* · Contado \$660\.00.*Faltan \$20\.00/ }).click();
  const detalle = page.getByRole('dialog', { name: /^Corte del / });
  await expect(detalle).toContainText('Reembolsos$0.00Total$180.00');
  await expect(detalle).toContainText('Esperado$680.00');
  await expect(detalle).toContainText(/Mesa 3 · Folio 1 · .*\$180\.00/);
  const antes = nombres().length;
  await detalle.getByRole('button', { name: 'Reimprimir' }).click();
  await expect(page.getByText('Se mandó a imprimir el corte.')).toBeVisible();
  await expect.poll(() => nombres().slice(antes)).toEqual(['corte']);
  expect(trabajos().at(-1)!.text).toContain('REIMPRESIÓN');
  await detalle.getByRole('button', { name: 'Volver' }).click();
  await page.getByRole('button', { name: 'Volver' }).click();
});

test('corte ciego: cierra sin ver lo esperado ni la diferencia, tampoco en el papel', async () => {
  await salir(page);
  await intentarEntrar(page, ANA.name, ANA.temporal);
  await page.getByLabel('Contraseña actual').fill(ANA.temporal);
  await page.getByLabel('Contraseña nueva', { exact: true }).fill(ANA.password);
  await page.getByLabel('Repite la contraseña nueva').fill(ANA.password);
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await esperarVenta(page, ANA.name);
  await pestana('Corte').click();
  await expect(page.getByRole('button', { name: 'Cortes anteriores' })).toHaveCount(0);
  await contar().getByRole('button', { name: 'Empezar a contar' }).click();
  await page.keyboard.type('77');
  await expect(contar()).toContainText('La diferencia la revisa quien tenga permiso.');
  await expect(page.getByRole('main')).not.toContainText('$');
  await page.keyboard.press('Enter');
  await expect(cerrar()).toContainText('Contado$77.00La diferencia la revisa quien tenga permiso.');
  await cerrar().getByRole('button', { name: 'Cerrar corte' }).click();
  await expect(page.getByText('Corte cerrado con $77.00 contados.')).toBeVisible();
  await expect.poll(() => nombres().at(-1)).toBe('corte');
  expect(trabajos().at(-1)!.text.match(/\$[\d,.]+/g)).toEqual(['$77.00']);
  expect(await invoke(page, 'cash.history')).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
});

test('tras un cierre brusco, la caja sigue cerrada y los cortes están, con la diferencia del ciego para quien puede verla', async () => {
  await expect.poll(respaldosDeCorte).toHaveLength(2);
  await matarArbol(app!);
  app = null;
  ({ app, page } = await launch(dataDir));
  await entrar(page, ADMIN.name, ADMIN.password);
  await pestana('Corte').click();
  await expect(page.getByLabel('Fondo inicial')).toBeVisible();
  await page.getByRole('button', { name: 'Cortes anteriores' }).click();
  await expect(page.getByRole('button', { name: /Cerró .* · Contado/ })).toHaveText([/Cerró Ana.*Faltan \$43\.00/, /Cerró Ivan.*Faltan \$20\.00/]);
});
