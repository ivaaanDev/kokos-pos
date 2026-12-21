// El candado de la sucursal con los canales reales: IPC + handlers + servicios sobre una base de verdad.
// Solo se suplanta Electron.

import type { IpcMainInvokeEvent } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { businessDate } from '@pos/core';
import { CHANNELS, type IpcResult, type SetupStatus } from '@pos/contracts';
import { openDatabase, type OpenedDatabase } from './db';
import { auditLog } from './db/schema';
import { buildHandlers, type AppFlags } from './handlers';
import { registerIpc, type HandlerMap } from './ipc';
import { createServices } from './services';
import { createAudit } from './services/audit';
import { BackupService } from './services/backup';
import { CashService } from './services/cash';
import { HistoryService } from './services/history';
import { PrintingService } from './services/printing';
import { SaleService } from './services/sale';
import { ensureDeviceId, requireStation } from './services/station';
import { MIGRATIONS, makeTestRoot, migrationsUpTo, removeDir, seedCash, TEST_PASSWORD, testHash } from './services/test-db';

type Listener = (event: IpcMainInvokeEvent, raw: unknown) => Promise<IpcResult<unknown>>;
const registered = new Map<string, Listener>();

vi.mock('electron', () => ({
  app: { getVersion: () => '1.2.3', isPackaged: false },
  dialog: {},
  ipcMain: { handle: (channel: string, listener: Listener) => registered.set(channel, listener) },
}));

const ANA = '11111111-1111-4111-8111-111111111111';
const NO_BRANCH = { ok: false, error: { code: 'CONFLICTO', message: 'La caja no tiene sucursal.' } };

let root: string;
let opened: OpenedDatabase;
let handlers: HandlerMap;
const log = { error: vi.fn() };
const unused = () => Promise.reject(new Error('no se usa en esta prueba'));
const call = (channel: string, raw?: unknown) => registered.get(channel)!({} as IpcMainInvokeEvent, raw);

/** Deja una base de la A3 (sin `branches` ni `audit_log`) con un admin y la abre con la versión actual, como main. */
beforeEach(async () => {
  registered.clear();
  log.error.mockReset();
  root = makeTestRoot();
  const file = join(root, 'caja.db');
  const old = openDatabase(file, migrationsUpTo(2, root), join(root, 'respaldos'));
  old.sqlite.prepare(`INSERT INTO operators (id, name, role, password_hash, permissions, active, must_change_password, created_at, updated_at)
    VALUES (?, 'Ana', 'admin', ?, '[]', 1, 0, '2026-12-01T12:00:00.000Z', '2026-12-01T12:00:00.000Z')`).run(ANA, await testHash(TEST_PASSWORD));
  old.sqlite.close();

  opened = openDatabase(file, MIGRATIONS, join(root, 'respaldos'));
  ensureDeviceId(opened.db);
  const services = createServices({ db: opened.db, audit: createAudit(opened.db, log), emit: () => undefined });
  const flags: AppFlags = { recoveredFromCrash: false };
  const printing = new PrintingService({
    db: opened.db, session: services.auth, audit: () => undefined, log: { info: () => undefined, warn: () => undefined, error: log.error }, emit: () => undefined,
    driver: { send: unused, status: unused, cancel: unused }, listPrinters: async () => [],
  });
  const backup = new BackupService({
    sqlite: opened.sqlite, db: opened.db, session: services.auth, audit: createAudit(opened.db, log), log: { info: () => undefined, warn: () => undefined, error: log.error },
    emit: () => undefined, dir: join(root, 'internos'), defaultFolder: join(root, 'externos'), dataDir: join(root, 'datos'),
  });
  const sale = new SaleService({ orders: services.orders, printer: printing, session: services.auth, audit: createAudit(opened.db, log), log });
  const cash = new CashService({ db: opened.db, session: services.auth, orders: services.orders, printer: printing, log });
  handlers = buildHandlers(flags, services, () => null, printing, sale, cash, backup, new HistoryService(opened.db, (id) => sale.detail(id)));
  registerIpc(handlers, {
    log,
    isPackaged: false,
    isTrustedSender: () => true,
    hasBranch: () => services.setupStatus().branch !== null,
    currentOperator: () => services.auth.current(),
    onDenied: () => undefined,
  });
});
afterEach(() => {
  opened.sqlite.close();
  removeDir(root);
});

const snapshot = () => Object.fromEntries(
  ['operators', 'login_locks', 'audit_log', 'settings', 'branches', 'categories', 'products', 'modifier_groups', 'modifiers', 'delivery_zones'].map((table) => [table, opened.sqlite.prepare(`SELECT * FROM ${table}`).all()]),
);

describe('base de la A3: con usuarios y sin sucursal', () => {
  it('la migración conserva a los usuarios y la caja solo pide la sucursal', async () => {
    expect(opened.sqlite.pragma('foreign_key_check')).toEqual([]);
    expect(await call('setup.status')).toEqual({ ok: true, data: { needsFirstAdmin: false, branch: null } });
  });

  it('auth.login se rechaza, correcta o incorrecta, y no escribe nada', async () => {
    const before = snapshot();
    expect(await call('auth.login', { operatorId: ANA, password: TEST_PASSWORD })).toEqual(NO_BRANCH);
    expect(await call('auth.login', { operatorId: ANA, password: 'equivocada' })).toEqual(NO_BRANCH);
    expect(snapshot()).toEqual(before);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('con la sucursal creada, el mismo login entra y la bitácora lleva la sucursal y la caja', async () => {
    const created = await call('setup.createBranch', { name: '  Centro ' }) as { ok: true; data: SetupStatus };
    expect(created).toMatchObject({ ok: true, data: { needsFirstAdmin: false, branch: { name: 'Centro' } } });
    expect(await call('auth.login', { operatorId: ANA, password: TEST_PASSWORD })).toMatchObject({ ok: true, data: { name: 'Ana', role: 'admin' } });

    const station = requireStation(opened.db);
    expect(station.branchId).toBe(created.data.branch!.id);
    const rows = opened.db.select().from(auditLog).all();
    expect(rows.map((r) => r.action).sort()).toEqual(['sesion.inicio', 'sucursal.creada']);
    for (const row of rows) expect(row).toMatchObject(station);
  });
});

describe('candado de la sucursal en todos los canales', () => {
  it('solo app.info, setup.status y setup.createBranch lo declaran', () => {
    expect(CHANNELS.filter((c) => handlers[c].allowWithoutBranch)).toEqual(['app.info', 'setup.status', 'setup.createBranch']);
  });

  it('los demás canales sin entrada responden CONFLICTO antes de pedir sesión', async () => {
    for (const c of ['auth.operators', 'auth.current', 'auth.logout', 'users.list', 'catalog.get', 'orders.list', 'sale.get', 'sale.minDeposit', 'cash.status', 'cash.cut', 'cash.history', 'printer.status', 'printer.cancelPending', 'printer.list', 'backup.status', 'backup.now', 'backup.pickFolder', 'backup.useDefaultFolder', 'diag.nativeDialog', 'diag.crashRenderer']) {
      expect(await call(c), c).toEqual(NO_BRANCH);
    }
    expect(await call('app.info')).toMatchObject({ ok: true, data: { version: '1.2.3' } });
  });

  it('tampoco se toca el catálogo', async () => {
    expect(await call('catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' })).toEqual(NO_BRANCH);
    expect(opened.sqlite.prepare('SELECT count(*) AS n FROM categories').get()).toEqual({ n: 0 });
  });

  it('tampoco se crea el primer admin', async () => {
    expect(await call('setup.createFirstAdmin', { name: 'Otro', password: 'clave-larga' })).toEqual(NO_BRANCH);
  });
});

describe('permisos del catálogo', () => {
  const BETO = '22222222-2222-4222-8222-222222222222';
  const CARLA = '33333333-3333-4333-8333-333333333333';
  const addPersonal = async (id: string, name: string, permissions: string[]) => {
    opened.sqlite.prepare(`INSERT INTO operators (id, name, role, password_hash, permissions, active, must_change_password, created_at, updated_at)
      VALUES (?, ?, 'personal', ?, ?, 1, 0, 'x', 'x')`).run(id, name, await testHash(TEST_PASSWORD), JSON.stringify(permissions));
  };
  const login = async (operatorId: string) => {
    await call('auth.logout');
    expect(await call('auth.login', { operatorId, password: TEST_PASSWORD })).toMatchObject({ ok: true });
  };
  const DENIED = { ok: false, error: { code: 'SIN_PERMISO', message: 'Tu usuario no tiene permiso para hacer esto.' } };

  beforeEach(async () => {
    await call('setup.createBranch', { name: 'Centro' });
    await addPersonal(BETO, 'Beto', ['venta.cobrar']);
    await addPersonal(CARLA, 'Carla', ['catalogo.editar']);
  });

  it('sin catalogo.editar se lee el catálogo, pero ningún cambio entra', async () => {
    await login(ANA);
    const created = await call('catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' }) as { ok: true; data: { id: string } };
    await login(BETO);
    expect(await call('catalog.get')).toMatchObject({ ok: true, data: { categories: [{ name: 'Pizzas' }] } });
    const id = created.data.id;
    const attempts: Array<[string, unknown]> = [
      ['catalog.saveCategory', { name: 'Postres', emoji: '🍰' }],
      ['catalog.saveProduct', { categoryId: id, name: 'Grande', priceCents: 100, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0 }],
      ['catalog.saveGroup', { categoryId: id, name: 'Extras', isSpecialty: false }],
      ['catalog.saveModifier', { groupId: id, name: 'Queso', priceCents: 0 }],
      ['catalog.saveZone', { name: 'Centro', costCents: 0, chargeMode: 'per_trip' }],
      ['catalog.setActive', { entity: 'category', id, active: false }],
    ];
    const before = snapshot();
    for (const [channel, input] of attempts) expect(await call(channel, input), channel).toEqual(DENIED);
    expect(snapshot()).toEqual(before);
  });

  it('un personal con catalogo.editar sí cambia, y la bitácora dice quién', async () => {
    await login(CARLA);
    expect(await call('catalog.saveZone', { name: 'Centro', costCents: 3000, chargeMode: 'per_trip' })).toMatchObject({ ok: true, data: { name: 'Centro' } });
    const row = opened.db.select().from(auditLog).all().find((r) => r.action === 'zona.creada');
    expect(row).toMatchObject({ operatorId: CARLA });
  });

  it('cobrar pide venta.cobrar; cocina y el mínimo, los suyos', async () => {
    await login(ANA);
    const category = await call('catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' }) as { ok: true; data: { id: string } };
    const saved = await call('catalog.saveProduct', {
      categoryId: category.data.id, name: 'Grande', priceCents: 18000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
    }) as { ok: true; data: { product: { id: string } } };
    const request = (extra: object = {}) => ({
      order: { id: crypto.randomUUID(), serviceType: 'pickup', items: [{ productId: saved.data.product.id, quantity: 1, modifierIds: [] }] },
      payments: [{ id: crypto.randomUUID(), method: 'cash', amountCents: 18000, receivedCents: 20000 }], paysInFull: true, printTicket: true, ...extra,
    });
    const paid = request();

    await login(CARLA); // solo `catalogo.editar`
    expect(await call('orders.charge', paid)).toEqual(DENIED);

    await login(BETO); // solo `venta.cobrar`: no necesita `comanda.crear`
    expect(await call('orders.charge', request({ totalCents: 1 }))).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
    expect(await call('orders.charge', paid)).toEqual({ ok: false, error: { code: 'CONFLICTO', message: 'La caja está cerrada. Ábrela para continuar.' } });
    seedCash(opened.db);
    expect(await call('orders.charge', paid)).toEqual({ ok: true, data: { folio: 1, papers: 'unconfigured', missingDepositCents: null, balanceCents: 0, changeCents: 2000 } });
    expect(await call('orders.sendKitchen', { id: paid.order.id })).toEqual(DENIED);
    expect(await call('orders.reprintKitchen', { id: paid.order.id })).toEqual(DENIED);
    expect(await call('sale.minDeposit')).toEqual({ ok: true, data: { cents: 10000 } });
    expect(await call('sale.setMinDeposit', { cents: 5000 })).toEqual(DENIED);

    await login(ANA);
    expect(await call('orders.sendKitchen', { id: paid.order.id })).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } }); // sin impresora
    expect(await call('sale.setMinDeposit', { cents: 5000 })).toEqual({ ok: true, data: { cents: 5000 } });
    const row = opened.db.select().from(auditLog).all().find((r) => r.action === 'anticipo.minimo');
    expect(row).toMatchObject({ operatorId: ANA, data: { minimo: 5000, anterior: 10000 } });
  });

  it('guardar un pedido pide comanda.crear; el pedido en curso, solo sesión', async () => {
    await login(ANA);
    const category = await call('catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' }) as { ok: true; data: { id: string } };
    const saved = await call('catalog.saveProduct', {
      categoryId: category.data.id, name: 'Grande', priceCents: 18000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
    }) as { ok: true; data: { product: { id: string } } };
    const draft = { id: crypto.randomUUID(), serviceType: 'pickup', items: [{ productId: saved.data.product.id, quantity: 1, modifierIds: [] }] };
    const orders = () => opened.sqlite.prepare('SELECT count(*) AS n FROM orders').get();

    await login(BETO); // solo `venta.cobrar`
    expect(await call('orders.save', draft)).toEqual(DENIED);
    expect(await call('sale.keep', draft)).toEqual({ ok: true, data: null });
    expect(orders()).toEqual({ n: 0 });

    await login(ANA); // el pedido en curso sigue al cambiar de usuario
    expect(await call('sale.get')).toEqual({ ok: true, data: { draft, lastFolio: null } });
    expect(await call('orders.save', { ...draft, totalCents: 1 })).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
    expect(await call('orders.save', draft)).toEqual({ ok: true, data: { folio: 1, papers: 'unconfigured', missingDepositCents: null } });
    expect(await call('orders.save', { ...draft, note: 'otra' })).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
    expect(orders()).toEqual({ n: 1 });

    await call('auth.logout');
    expect(await call('sale.get')).toMatchObject({ ok: false, error: { code: 'SIN_SESION' } });
  });

  it('comandas: cada acción pide su permiso, y dos cancelaciones a la vez devuelven una sola', async () => {
    await addPersonal('44444444-4444-4444-8444-444444444444', 'Dora', ['comanda.crear', 'comanda.cancelar']);
    await login(ANA);
    const category = await call('catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' }) as { ok: true; data: { id: string } };
    const saved = await call('catalog.saveProduct', {
      categoryId: category.data.id, name: 'Grande', priceCents: 18000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
    }) as { ok: true; data: { product: { id: string } } };
    seedCash(opened.db);
    const id = crypto.randomUUID();
    const payment = { id: crypto.randomUUID(), method: 'cash', amountCents: 18000 };
    const collect = { id, payments: [payment], paysInFull: true, markDelivered: false, printTicket: true };
    const cancel = () => ({ id, reason: 'Lo pidió el cliente', refunds: [{ id: crypto.randomUUID(), paymentId: payment.id, method: 'cash' }] });
    const draft = { id, serviceType: 'pickup', scheduledFor: '2099-12-19T20:30:00.000Z', items: [{ productId: saved.data.product.id, quantity: 1, modifierIds: [] }] };
    expect(await call('orders.save', draft)).toMatchObject({ ok: true });

    await login(CARLA); // solo `catalogo.editar`
    expect(await call('orders.collect', collect)).toEqual(DENIED);
    expect(await call('orders.setDelivered', { id, delivered: true })).toEqual(DENIED);
    expect(await call('orders.printBill', { id })).toEqual(DENIED);
    expect(await call('orders.cancel', { id, reason: 'x', refunds: [] })).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });

    await login(BETO); // solo `venta.cobrar`
    expect(await call('orders.list')).toMatchObject({ ok: true, data: [{ id, balanceCents: 18000, kitchen: 'never' }] });
    expect(await call('orders.collect', { ...collect, totalCents: 1 })).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
    expect(await call('orders.collect', collect)).toMatchObject({ ok: true, data: { balanceCents: 0 } });

    await login('44444444-4444-4444-8444-444444444444'); // cancela abiertas, no pagadas
    expect(await call('orders.cancel', cancel())).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
    expect(await call('orders.cancel', { ...cancel(), amountCents: 1 })).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });

    await login(ANA);
    const answers = await Promise.all([call('orders.cancel', cancel()), call('orders.cancel', cancel())]);
    expect(answers).toMatchObject([{ ok: true, data: { cashCents: 18000 } }, { ok: false, error: { code: 'CONFLICTO' } }]);
    expect(opened.sqlite.prepare("SELECT count(*) AS n, sum(amount_cents) AS cents FROM payments WHERE kind = 'refund'").get()).toEqual({ n: 1, cents: 18000 });
  });

  it('caja: cada acción pide su permiso, y sin caja.verEsperado no llega ningún importe', async () => {
    const DORA = '44444444-4444-4444-8444-444444444444';
    await addPersonal(DORA, 'Dora', ['caja.abrir', 'caja.salida']);
    const open = { id: crypto.randomUUID(), openingCents: 50000 };
    const move = () => ({ id: crypto.randomUUID(), amountCents: 10000, reason: 'Gas' });

    await login(CARLA); // solo `catalogo.editar`
    for (const [channel, input] of [['cash.open', open], ['cash.moveIn', move()], ['cash.moveOut', { ...move(), kind: 'gasto' }]] as const) {
      expect(await call(channel, input), channel).toEqual(DENIED);
    }
    expect(await call('cash.status')).toEqual({ ok: true, data: null });

    await login(DORA);
    expect(await call('cash.open', open)).toEqual({ ok: true, data: { drawer: 'unconfigured' } });
    expect(await call('cash.moveIn', move())).toEqual(DENIED);
    expect(await call('cash.moveOut', { ...move(), kind: 'gasto' })).toMatchObject({ ok: true });
    expect(await call('cash.cut')).toEqual({ ok: true, data: { cut: null, receivables: { count: 0, amountCents: null } } });
    const tooMuch = await call('cash.moveOut', { ...move(), kind: 'retiro', amountCents: 40001 });
    expect(tooMuch).toMatchObject({ ok: false, error: { code: 'CONFLICTO' } });
    expect(JSON.stringify(tooMuch)).not.toContain('400');

    await login(ANA);
    expect(await call('cash.status')).toMatchObject({ ok: true, data: { id: open.id, openedByName: 'Dora' } });
    expect(await call('cash.cut')).toMatchObject({ ok: true, data: { cut: { openingCents: 50000, outflowsCents: 10000, expectedCents: 40000 } } });
  });

  it('corte: contar y cerrar piden caja.corte; los anteriores, caja.verEsperado', async () => {
    const EVA = '55555555-5555-4555-8555-555555555555';
    await addPersonal(EVA, 'Eva', ['caja.corte']);
    const id = seedCash(opened.db, 50000);
    const close = { id, countedCents: 49000 };

    await login(CARLA); // solo `catalogo.editar`
    expect(await call('cash.count', { id })).toEqual(DENIED);
    expect(await call('cash.close', close)).toEqual(DENIED);

    await login(EVA); // corte ciego
    expect(await call('cash.count', { id })).toEqual({ ok: true, data: { drawer: 'unconfigured' } });
    expect(await call('cash.close', close)).toEqual({ ok: true, data: { countedCents: 49000, differenceCents: null, papers: 'unconfigured' } });
    expect(await call('cash.history')).toEqual(DENIED);
    for (const channel of ['cash.historyDetail', 'cash.reprint']) expect(await call(channel, { id }), channel).toEqual(DENIED);

    await login(ANA);
    expect(await call('cash.history')).toMatchObject({ ok: true, data: [{ id, closedByName: 'Eva', expectedCents: 50000, differenceCents: -1000 }] });
    expect(await call('cash.reprint', { id })).toEqual({ ok: true, data: { papers: 'unconfigured' } });
  });

  it('ventas: ver pide venta.verDelDia; reimprimir y cancelar, los suyos', async () => {
    const EVA = '55555555-5555-4555-8555-555555555555';
    await addPersonal(EVA, 'Eva', ['venta.verDelDia']);
    await login(ANA);
    const category = await call('catalog.saveCategory', { name: 'Pizzas', emoji: '🍕' }) as { ok: true; data: { id: string } };
    const saved = await call('catalog.saveProduct', {
      categoryId: category.data.id, name: 'Grande', priceCents: 18000, chargesDelivery: false, freeSpecialties: 0, extraSpecialtyPriceCents: 0,
    }) as { ok: true; data: { product: { id: string } } };
    seedCash(opened.db);
    const paymentId = crypto.randomUUID();
    const id = crypto.randomUUID();
    expect(await call('orders.charge', {
      order: { id, serviceType: 'pickup', customerName: 'Laura', items: [{ productId: saved.data.product.id, quantity: 1, modifierIds: [] }] },
      payments: [{ id: paymentId, method: 'card', amountCents: 18000 }], paysInFull: true, printTicket: true,
    })).toMatchObject({ ok: true });

    const correction = { id: crypto.randomUUID(), paymentId, from: 'card', method: 'cash', reason: 'Error al capturar' };
    const today = businessDate(new Date().toISOString());
    await login(BETO); // solo `venta.cobrar`
    for (const [channel, input] of [['history.day', { date: today }], ['history.search', { text: 'laura' }], ['history.order', { id }]] as const) {
      expect(await call(channel, input), channel).toEqual(DENIED);
    }

    await login(EVA);
    expect(await call('history.day', { date: today })).toMatchObject({ ok: true, data: { orders: [{ id }], collected: { card: 18000 }, netCents: 18000 } });
    expect(await call('history.search', { text: 'LAURA' })).toMatchObject({ ok: true, data: { orders: [{ id }], hasMore: false } });
    expect(await call('history.order', { id })).toMatchObject({ ok: true, data: { balanceCents: 0, prints: [] } });
    for (const [channel, input] of [['history.day', {}], ['history.day', { date: '2026-02-30' }], ['history.day', { date: 'ayer' }], ['history.search', { text: '  ' }], ['history.order', { id, all: true }]] as const) {
      expect(await call(channel, input), JSON.stringify(input)).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
    }
    expect(await call('orders.reprintTicket', { id })).toEqual(DENIED);
    expect(await call('orders.correctMethod', correction)).toEqual(DENIED);
    expect(await call('orders.cancel', { id, reason: 'x', refunds: [] })).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });

    await login(ANA);
    expect(await call('orders.reprintTicket', { id })).toMatchObject({ ok: false, error: { code: 'CONFLICTO', message: 'No hay impresora elegida en esta caja.' } });
    for (const patch of [{ reason: ' ' }, { method: 'cheque' }, { amountCents: 1 }]) {
      expect(await call('orders.correctMethod', { ...correction, ...patch }), JSON.stringify(patch)).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
    }
    expect(await call('orders.correctMethod', correction)).toEqual({ ok: true, data: null });
    expect(await call('history.day', { date: today })).toMatchObject({ ok: true, data: { collected: { cash: 18000, card: 0 }, correctedAfterCut: 0 } });
  });

  it('respaldos: solo con config.admin, y la bitácora dice quién respaldó', async () => {
    const channels = ['backup.status', 'backup.now', 'backup.pickFolder', 'backup.useDefaultFolder'];
    await call('auth.logout');
    for (const c of channels) expect(await call(c), c).toMatchObject({ ok: false, error: { code: 'SIN_SESION' } });
    await login(CARLA);
    for (const c of channels) expect(await call(c), c).toEqual(DENIED);
    expect(existsSync(join(root, 'internos'))).toBe(false);

    await login(ANA);
    expect(await call('backup.now')).toMatchObject({ ok: true, data: { last: { reason: 'manual' }, warning: null } });
    const row = opened.db.select().from(auditLog).all().find((r) => r.action === 'respaldo.manual');
    expect(row).toMatchObject({ operatorId: ANA });
    expect(JSON.stringify(row)).not.toContain(root);
  });

  it('sin sesión, ni leer', async () => {
    await call('auth.logout');
    expect(await call('catalog.get')).toMatchObject({ ok: false, error: { code: 'SIN_SESION' } });
  });
});
