// El candado de la sucursal con los canales reales: IPC + handlers + servicios sobre una base de verdad.
// Solo se suplanta Electron.

import type { IpcMainInvokeEvent } from 'electron';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHANNELS, type IpcResult, type SetupStatus } from '@pos/contracts';
import { openDatabase, type OpenedDatabase } from './db';
import { auditLog } from './db/schema';
import { buildHandlers, type AppFlags } from './handlers';
import { registerIpc, type HandlerMap } from './ipc';
import { createServices } from './services';
import { createAudit } from './services/audit';
import { ensureDeviceId, requireStation } from './services/station';
import { MIGRATIONS, makeTestRoot, migrationsUpTo, removeDir, TEST_PASSWORD, testHash } from './services/test-db';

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
  handlers = buildHandlers(flags, services, () => null, { printers: async () => [], run: async () => ({ ok: true, ms: 0, message: '' }) });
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
  ['operators', 'login_locks', 'audit_log', 'settings', 'branches'].map((table) => [table, opened.sqlite.prepare(`SELECT * FROM ${table}`).all()]),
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
    for (const c of ['auth.operators', 'auth.current', 'auth.logout', 'users.list', 'diag.nativeDialog', 'diag.crashRenderer']) {
      expect(await call(c), c).toEqual(NO_BRANCH);
    }
    expect(await call('app.info')).toMatchObject({ ok: true, data: { version: '1.2.3' } });
  });

  it('tampoco se crea el primer admin', async () => {
    expect(await call('setup.createFirstAdmin', { name: 'Otro', password: 'clave-larga' })).toEqual(NO_BRANCH);
  });
});
