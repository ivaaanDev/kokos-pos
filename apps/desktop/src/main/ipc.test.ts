import type { IpcMainInvokeEvent } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHANNELS, type CurrentOperator, type IpcResult } from '@pos/contracts';
import { PosError } from './errors';
import { registerIpc, type HandlerMap, type IpcDeps } from './ipc';

type Listener = (event: IpcMainInvokeEvent, raw: unknown) => Promise<IpcResult<unknown>>;
const registered = new Map<string, Listener>();

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, listener: Listener) => registered.set(channel, listener) },
}));

const event = {} as IpcMainInvokeEvent;

const stub = () => { throw new Error('no se usa en esta prueba'); };

const handlers = (overrides: Partial<HandlerMap> = {}): HandlerMap => ({
  'app.info': { auth: 'publico', run: () => ({ version: '1.2.3', isPackaged: false, recoveredFromCrash: false }) },
  'setup.status': { auth: 'publico', run: stub },
  'setup.createBranch': { auth: 'publico', allowWithoutBranch: true, run: stub },
  'setup.createFirstAdmin': { auth: 'publico', run: stub },
  'auth.operators': { auth: 'publico', run: stub },
  'auth.login': { auth: 'publico', run: stub },
  'auth.current': { auth: 'publico', run: stub },
  'auth.logout': { allowWhileMustChange: true, run: stub },
  'auth.changePassword': { allowWhileMustChange: true, run: stub },
  'users.list': { permission: 'usuarios.admin', run: () => [] },
  'users.create': { permission: 'usuarios.admin', run: stub },
  'users.update': { permission: 'usuarios.admin', run: stub },
  'users.setPassword': { permission: 'usuarios.admin', run: stub },
  'users.setActive': { permission: 'usuarios.admin', run: stub },
  'users.unlock': { permission: 'usuarios.admin', run: stub },
  'catalog.get': { run: stub },
  'catalog.saveCategory': { permission: 'catalogo.editar', run: stub },
  'catalog.saveProduct': { permission: 'catalogo.editar', run: stub },
  'catalog.saveGroup': { permission: 'catalogo.editar', run: stub },
  'catalog.saveModifier': { permission: 'catalogo.editar', run: stub },
  'catalog.saveZone': { permission: 'catalogo.editar', run: stub },
  'catalog.setActive': { permission: 'catalogo.editar', run: stub },
  'diag.nativeDialog': { permission: 'config.admin', run: () => ({ response: 0 }) },
  'diag.crashRenderer': { devOnly: true, permission: 'config.admin', run: () => null },
  'orders.save': { permission: 'comanda.crear', run: stub },
  'sale.get': { run: stub },
  'orders.charge': { permission: 'venta.cobrar', run: stub },
  'orders.list': { run: stub },
  'orders.get': { run: stub },
  'orders.collect': { permission: 'venta.cobrar', run: stub },
  'orders.update': { permission: 'comanda.crear', run: stub },
  'orders.setDelivered': { permission: 'comanda.crear', run: () => null },
  'orders.cancel': { run: stub },
  'orders.correctMethod': { permission: 'venta.metodoPago', run: stub },
  'orders.printBill': { permission: 'comanda.crear', run: () => null },
  'orders.sendKitchen': { permission: 'comanda.crear', run: stub },
  'orders.reprintKitchen': { permission: 'venta.reimprimir', run: stub },
  'orders.reprintTicket': { permission: 'venta.reimprimir', run: stub },
  'history.day': { permission: 'venta.verDelDia', run: stub },
  'history.search': { permission: 'venta.verDelDia', run: stub },
  'history.order': { permission: 'venta.verDelDia', run: stub },
  'sale.keep': { run: () => null },
  'sale.keepEdit': { run: () => null },
  'sale.minDeposit': { run: stub },
  'sale.setMinDeposit': { permission: 'config.admin', run: stub },
  'cash.status': { run: () => null },
  'cash.cut': { run: () => null },
  'cash.open': { permission: 'caja.abrir', run: stub },
  'cash.moveIn': { permission: 'caja.entrada', run: stub },
  'cash.moveOut': { permission: 'caja.salida', run: stub },
  'cash.count': { permission: 'caja.corte', run: stub },
  'cash.close': { permission: 'caja.corte', run: stub },
  'cash.history': { permission: 'caja.verEsperado', run: () => [] },
  'cash.historyDetail': { permission: 'caja.verEsperado', run: stub },
  'cash.reprint': { permission: 'caja.verEsperado', run: stub },
  'printer.status': { run: stub },
  'printer.cancelPending': { run: stub },
  'printer.dismissNotice': { run: stub },
  'printer.list': { permission: 'config.admin', run: () => [] },
  'printer.select': { permission: 'config.admin', run: stub },
  'diag.printSample': { permission: 'config.admin', run: stub },
  'diag.printerFlags': { permission: 'config.admin', run: stub },
  'backup.status': { permission: 'config.admin', run: stub },
  'backup.now': { permission: 'config.admin', run: stub },
  'backup.pickFolder': { permission: 'config.admin', run: stub },
  'backup.useDefaultFolder': { permission: 'config.admin', run: stub },
  ...overrides,
});

const ADMIN: CurrentOperator = { id: 'a1', name: 'Ivan', role: 'admin', permissions: [], mustChangePassword: false };
const PERSONAL: CurrentOperator = { id: 'p1', name: 'Ana', role: 'personal', permissions: ['venta.cobrar'], mustChangePassword: false };

const setup = (map: HandlerMap, deps: Partial<IpcDeps> = {}) => {
  const log = { error: vi.fn() };
  const onDenied = vi.fn();
  registerIpc(map, { log, isPackaged: false, isTrustedSender: () => true, hasBranch: () => true, currentOperator: () => ADMIN, onDenied, ...deps });
  const call = (channel: string, raw?: unknown) => registered.get(channel)!(event, raw);
  return { log, onDenied, call };
};

beforeEach(() => registered.clear());

describe('registerIpc', () => {
  it('registra todos los canales del contrato', () => {
    setup(handlers());
    expect([...registered.keys()].sort()).toEqual([...CHANNELS].sort());
  });

  it('responde con el sobre ok y el dato del handler', async () => {
    const { call } = setup(handlers());
    expect(await call('app.info')).toEqual({ ok: true, data: { version: '1.2.3', isPackaged: false, recoveredFromCrash: false } });
  });

  it('un origen ajeno recibe SIN_PERMISO y el handler no corre', async () => {
    const run = vi.fn(() => ({ response: 0 }));
    const { call } = setup(handlers({ 'diag.nativeDialog': { permission: 'config.admin', run } }), { isTrustedSender: () => false });
    expect(await call('diag.nativeDialog')).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
    expect(run).not.toHaveBeenCalled();
  });

  it('un canal solo-desarrollo responde SIN_PERMISO en la app instalada', async () => {
    const run = vi.fn(() => null);
    const { call } = setup(handlers({ 'diag.crashRenderer': { devOnly: true, permission: 'config.admin', run } }), { isPackaged: true });
    expect(await call('diag.crashRenderer')).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
    expect(run).not.toHaveBeenCalled();
  });

  it('un canal sin devOnly sí corre en la app instalada', async () => {
    const { call } = setup(handlers(), { isPackaged: true });
    expect(await call('diag.nativeDialog')).toEqual({ ok: true, data: { response: 0 } });
  });

  it('una entrada que no cumple el contrato da VALIDACION', async () => {
    const run = vi.fn(() => ({ response: 0 }));
    const { call } = setup(handlers({ 'diag.nativeDialog': { permission: 'config.admin', run } }));
    expect(await call('diag.nativeDialog', { cualquier: 'cosa' })).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
    expect(run).not.toHaveBeenCalled();
  });

  it('un PosError llega con su código y su mensaje, sin ir al log', async () => {
    const { call, log } = setup(handlers({
      'app.info': { auth: 'publico', run: () => { throw new PosError('CONFLICTO', 'Ya existe.'); } },
    }));
    expect(await call('app.info')).toEqual({ ok: false, error: { code: 'CONFLICTO', message: 'Ya existe.' } });
    expect(log.error).not.toHaveBeenCalled();
  });

  it('un error inesperado da INTERNO con un mensaje genérico y queda en el log', async () => {
    const boom = new Error('detalle interno');
    const { call, log } = setup(handlers({
      'app.info': { auth: 'publico', run: async () => { throw boom; } },
    }));
    const result = await call('app.info');
    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNO' } });
    expect(JSON.stringify(result)).not.toContain('detalle interno');
    expect(log.error).toHaveBeenCalledWith('[ipc] app.info', boom);
  });
});

describe('sesión y permisos', () => {
  it('sin sesión, un canal con sesión responde SIN_SESION y el handler no corre', async () => {
    const run = vi.fn(() => []);
    const { call } = setup(handlers({ 'users.list': { permission: 'usuarios.admin', run } }), { currentOperator: () => null });
    expect(await call('users.list')).toMatchObject({ ok: false, error: { code: 'SIN_SESION' } });
    expect(run).not.toHaveBeenCalled();
  });

  it('un canal público responde sin sesión', async () => {
    const { call } = setup(handlers(), { currentOperator: () => null });
    expect(await call('app.info')).toMatchObject({ ok: true });
  });

  it('con la contraseña pendiente solo pasan los canales que lo permiten', async () => {
    const logout = vi.fn(() => null);
    const must = { ...ADMIN, mustChangePassword: true };
    const { call } = setup(handlers({ 'auth.logout': { allowWhileMustChange: true, run: logout } }), { currentOperator: () => must });
    expect(await call('users.list')).toMatchObject({ ok: false, error: { code: 'DEBE_CAMBIAR_CONTRASENA' } });
    expect(await call('diag.nativeDialog')).toMatchObject({ ok: false, error: { code: 'DEBE_CAMBIAR_CONTRASENA' } });
    expect(await call('auth.logout')).toEqual({ ok: true, data: null });
  });

  it('un personal sin config.admin no abre Diagnóstico, y queda anotado', async () => {
    const run = vi.fn(() => ({ response: 0 }));
    const { call, onDenied } = setup(handlers({ 'diag.nativeDialog': { permission: 'config.admin', run } }), { currentOperator: () => PERSONAL });
    expect(await call('diag.nativeDialog')).toMatchObject({ ok: false, error: { code: 'SIN_PERMISO' } });
    expect(run).not.toHaveBeenCalled();
    expect(onDenied).toHaveBeenCalledWith('diag.nativeDialog', 'config.admin', PERSONAL);
  });

  it('la validación va antes que la sesión: una entrada inválida no revela nada de la sesión', async () => {
    const currentOperator = vi.fn(() => null);
    const { call } = setup(handlers(), { currentOperator });
    expect(await call('users.unlock', { id: 'no-es-uuid' })).toMatchObject({ ok: false, error: { code: 'VALIDACION' } });
    expect(currentOperator).not.toHaveBeenCalled();
  });
});
