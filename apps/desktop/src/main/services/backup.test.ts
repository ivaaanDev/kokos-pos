// De Mostrador (services/backup.test.ts), con lo que cambia en Koko's: avisos al momento, reintentos, corte, permisos y bitácora.

import Database from 'better-sqlite3';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackupStatus, CurrentOperator } from '@pos/contracts';
import { fileStamp } from '../db';
import { BackupService, CHECK_MS, type BackupDeps } from './backup';
import { getSetting, setSetting } from './settings';
import { openTestDb, removeDir, seedBranch, type TestDb } from './test-db';

let t: TestDb;
let clock: number;
let internal: string;
let external: string; // carpeta elegida
let defaultFolder: string;
let events: BackupStatus[];
let logged: string[];
let operator: CurrentOperator | null;

const push = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
const make = (over: Partial<BackupDeps> = {}): BackupService => new BackupService({
  sqlite: t.sqlite, db: t.db, session: { current: () => operator }, audit: t.audit, log: { info: push, warn: push, error: push },
  emit: (status) => { events.push(status); }, dir: internal, defaultFolder, dataDir: join(t.root, 'datos'),
  now: () => (clock += 1000), retryDelayMs: 1, ...over,
});

beforeEach(() => {
  t = openTestDb();
  clock = Date.parse('2026-12-01T18:00:00Z');
  events = [];
  logged = [];
  operator = { id: 'ana', name: 'Ana', role: 'admin', permissions: [], mustChangePassword: false };
  internal = join(t.root, 'datos', 'respaldos');
  external = join(t.root, 'usb');
  defaultFolder = join(t.root, 'Documentos', 'KokosPOS', 'Respaldos');
  mkdirSync(external);
});
afterEach(() => {
  vi.useRealTimers();
  t.cleanup();
});

const backups = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith('respaldo-') && f.endsWith('.db')) : []);
const put = (value: string) => setSetting(t.db, 'printer_name', value, 'x');
const read = (file: string): unknown => {
  const db = new Database(file);
  try {
    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    return db.prepare("SELECT value FROM settings WHERE key = 'printer_name'").pluck().get();
  } finally { db.close(); }
};
const blockDefault = () => writeFileSync(join(t.root, 'Documentos'), 'no es carpeta');
const busy = (code: string) => Object.assign(new Error(`${code}: ${external}`), { code });

describe('el respaldo', () => {
  it('es una base válida, en un solo archivo, dentro y fuera de los datos', async () => {
    put('POS80'); // sigue en el WAL: la base está abierta
    const status = await make().manual();
    for (const dir of [internal, defaultFolder]) {
      expect(readdirSync(dir)).toHaveLength(1); // ni .tmp, ni -wal, ni -shm
      expect(read(join(dir, backups(dir)[0]!))).toBe('POS80');
      expect(readdirSync(dir)).toHaveLength(1);
    }
    expect(status).toMatchObject({ last: { reason: 'manual' }, folder: defaultFolder, customFolder: null, warning: null });
    expect(events).toEqual([status]);
  });

  it('conserva los últimos 30 en cada carpeta, sin tocar otros archivos', async () => {
    const svc = make();
    await svc.setFolder(external);
    mkdirSync(internal, { recursive: true });
    writeFileSync(join(external, 'notas.txt'), 'mía');
    writeFileSync(join(internal, 'antes-de-actualizar-2026.db'), 'x');
    const old = Array.from({ length: 33 }, (_, i) => `respaldo-${fileStamp(new Date(Date.parse('2026-11-01T18:00:00Z') + i * 1000))}-auto.db`);
    for (const dir of [external, internal]) for (const name of old) writeFileSync(join(dir, name), 'anterior');
    await svc.manual();
    for (const dir of [external, internal]) {
      const kept = backups(dir).sort();
      expect(kept).toHaveLength(30);
      expect(kept[0]).toBe(old[4]);
      expect(kept[29]).toMatch(/-manual\.db$/);
    }
    expect(existsSync(join(external, 'notas.txt'))).toBe(true);
    expect(existsSync(join(internal, 'antes-de-actualizar-2026.db'))).toBe(true);
  });

  it('borra lo que un apagón dejó a medias, y solo eso', async () => {
    const svc = make();
    await svc.setFolder(external);
    mkdirSync(internal, { recursive: true });
    for (const dir of [internal, external]) {
      for (const f of ['respaldo-viejo.db.tmp', 'respaldo-viejo.db.tmp-wal', 'respaldo-viejo.db.tmp-shm', 'ajeno.tmp']) writeFileSync(join(dir, f), 'x');
    }
    await svc.manual();
    for (const dir of [internal, external]) expect(readdirSync(dir).filter((f) => !f.endsWith('.db'))).toEqual(['ajeno.tmp']);
  });

  it.runIf(process.platform !== 'win32')('en Linux: 0700 en las carpetas de la app, 0600 en cada respaldo, y la elegida no cambia', async () => {
    const mode = (path: string) => statSync(path).mode & 0o777;
    mkdirSync(internal, { recursive: true, mode: 0o755 });
    const svc = make();
    await svc.manual();
    const before = mode(external);
    await svc.setFolder(external);
    await svc.manual();
    expect([mode(internal), mode(defaultFolder), mode(external)]).toEqual([0o700, 0o700, before]);
    for (const dir of [internal, defaultFolder, external]) for (const f of backups(dir)) expect(mode(join(dir, f)), f).toBe(0o600);
  });
});

describe('la carpeta', () => {
  it('elegida: respalda ahí y no toca la de por omisión', async () => {
    const svc = make();
    expect(await svc.setFolder(external)).toMatchObject({ folder: external, customFolder: external });
    expect(await svc.manual()).toMatchObject({ folder: external, warning: null });
    expect(backups(external)).toHaveLength(1);
    expect(existsSync(defaultFolder)).toBe(false);
  });

  it('desconectada: usa la de por omisión, avisa y no la vuelve a crear; al volver, se usa otra vez', async () => {
    const svc = make();
    await svc.setFolder(external);
    removeDir(external);
    const status = await svc.manual();
    expect(existsSync(external)).toBe(false);
    expect(backups(defaultFolder)).toHaveLength(1);
    expect(status).toMatchObject({ folder: defaultFolder, customFolder: external });
    expect(status.warning).toContain('no está disponible');
    expect(status.warning).toContain(defaultFolder);

    mkdirSync(external);
    expect((await svc.status()).warning).toContain('Quedó en'); // ya está, pero el último no llegó ahí
    expect(await svc.manual()).toMatchObject({ folder: external, warning: null });
    expect(backups(external)).toHaveLength(1);
  });

  it('al cambiarla no se queda ni la ruta ni el aviso de la anterior', async () => {
    const svc = make();
    await svc.setFolder(external);
    removeDir(external);
    await svc.manual();
    expect(await svc.useDefaultFolder()).toMatchObject({ folder: defaultFolder, customFolder: null, warning: null });
    const other = join(t.root, 'usb2');
    mkdirSync(other);
    expect(await svc.setFolder(other)).toMatchObject({ folder: other, warning: null });
  });

  it('no acepta una dentro de los datos, una que no existe ni un archivo', async () => {
    const svc = make();
    mkdirSync(internal, { recursive: true });
    const file = join(t.root, 'archivo.txt');
    writeFileSync(file, 'x');
    await expect(svc.setFolder(join(t.root, 'datos'))).rejects.toThrow(/fuera de los datos/);
    await expect(svc.setFolder(internal)).rejects.toThrow(/fuera de los datos/);
    await expect(svc.setFolder(join(t.root, 'no-existe'))).rejects.toThrow(/No se puede guardar/);
    await expect(svc.setFolder(file)).rejects.toThrow(/No se puede guardar/);
    expect(getSetting(t.db, 'backup_secondary_dir')).toBeNull();
  });

  it('si ninguna externa sirve, queda la interna y lo dice', async () => {
    blockDefault();
    expect((await make().manual()).warning).toContain('solo quedó dentro');
    expect(backups(internal)).toHaveLength(1);
  });
});

describe('OneDrive o el antivirus tienen el archivo', () => {
  it.each(['EBUSY', 'EPERM'])('%s: reintenta el renombrado hasta 3 veces y sale', async (code) => {
    const failures = new Map<string, number>();
    const svc = make({
      rename: async (from, to) => {
        const n = failures.get(to) ?? 0;
        if (n < 3) { failures.set(to, n + 1); throw busy(code); }
        await rename(from, to);
      },
    });
    expect((await svc.manual()).warning).toBeNull();
    expect([...failures.values()]).toEqual([3, 3]); // la interna y la externa
    expect(backups(defaultFolder)).toHaveLength(1);
  });

  it('si no la suelta, la elegida se da por fallida, sin dejar el .tmp', async () => {
    let tries = 0;
    const svc = make({
      rename: async (from, to) => {
        if (to.startsWith(external)) { tries += 1; throw busy('EBUSY'); }
        await rename(from, to);
      },
    });
    await svc.setFolder(external);
    expect((await svc.manual()).warning).toContain('Quedó en');
    expect(tries).toBe(4); // el primero y 3 más
    expect(readdirSync(external)).toEqual([]);
    expect(backups(defaultFolder)).toHaveLength(1);
  });

  it('otro error no se reintenta', async () => {
    let tries = 0;
    await expect(make({ rename: async () => { tries += 1; throw busy('ENOSPC'); } }).manual()).rejects.toThrow(/No se pudo hacer el respaldo/);
    expect(tries).toBe(1);
  });
});

describe('cuándo respalda', () => {
  const tick = () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

  it('uno por día de negocio, también si la app pasa la medianoche abierta', async () => {
    tick();
    seedBranch(t.db);
    const svc = make();
    svc.scheduleDaily();
    await vi.waitFor(() => expect(events).toHaveLength(1));
    vi.advanceTimersByTime(CHECK_MS * 3);
    clock = Date.parse('2026-12-02T05:00:00Z'); // 11 de la noche del día 1
    vi.advanceTimersByTime(CHECK_MS);
    await new Promise((done) => setTimeout(done, 50));
    expect(backups(internal)).toHaveLength(1);
    clock = Date.parse('2026-12-02T06:10:00Z'); // ya es el día 2
    vi.advanceTimersByTime(CHECK_MS);
    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect(backups(internal).every((f) => f.endsWith('-auto.db'))).toBe(true);
    svc.stop();
    expect(t.audited).toEqual([]);
  });

  it('uno a mano cuenta como el del día: al reabrir no sale el automático, y al día siguiente sí', async () => {
    seedBranch(t.db);
    const before = make();
    await before.manual();
    before.stop();

    const reopened = make();
    reopened.scheduleDaily();
    await new Promise((done) => setTimeout(done, 100));
    expect(backups(internal)).toHaveLength(1);
    reopened.stop();

    clock = Date.parse('2026-12-02T15:00:00Z');
    const nextDay = make();
    nextDay.scheduleDaily();
    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect(events[1]!.last?.reason).toBe('auto');
    nextDay.stop();
  });

  it('sin sucursal todavía no hay nada que respaldar', async () => {
    const svc = make();
    svc.scheduleDaily();
    await new Promise((done) => setTimeout(done, 50));
    expect(existsSync(internal)).toBe(false);
    svc.stop();
  });

  it('si falla no lanza, avisa y lo intenta otra vez a los 30 minutos', async () => {
    tick();
    seedBranch(t.db);
    let full = true;
    const svc = make({ rename: async (from, to) => { if (full) throw busy('ENOSPC'); await rename(from, to); } });
    svc.scheduleDaily();
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]).toMatchObject({ last: null, warning: expect.stringContaining('falló') as string });
    expect(readdirSync(internal)).toEqual([]);
    full = false;
    vi.advanceTimersByTime(CHECK_MS);
    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect(events[1]).toMatchObject({ last: { reason: 'auto' }, warning: null });
    svc.stop();
  });

  it('uno a la vez: dos pedidos juntos comparten el mismo', async () => {
    const svc = make();
    await Promise.all([svc.manual(), svc.manual()]);
    expect(backups(internal)).toHaveLength(1);
  });

  it('el del corte no se junta con uno en curso: hace otro, con el corte dentro', async () => {
    let corte = false;
    const svc: BackupService = make({
      rename: async (from, to) => {
        if (!corte) { corte = true; put('corte cerrado'); svc.afterCorte(); } // el primero ya copió la base
        await rename(from, to);
      },
    });
    await svc.manual();
    await vi.waitFor(() => expect(events).toHaveLength(2));
    const file = backups(internal).find((f) => f.endsWith('-corte.db'));
    expect(read(join(internal, file!))).toBe('corte cerrado');
  });

  it('un fallo en el del corte tampoco lanza', async () => {
    make({ rename: async () => { throw busy('ENOSPC'); } }).afterCorte();
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]!.warning).toContain('falló');
  });

  it('cerrar la app a medio respaldo no truena ni deja un respaldo a medias', async () => {
    const svc = make();
    const pending = svc.manual();
    svc.stop();
    t.sqlite.close();
    await expect(pending).rejects.toThrow();
    expect(readdirSync(internal)).toEqual([]);
    expect(events).toEqual([]);
  });
});

describe('evento backup.changed', () => {
  it('trae rutas: no sale sin sesión ni con un personal, aunque el respaldo sí se haga', async () => {
    const svc = make();
    operator = null;
    await svc.manual();
    operator = { id: 'beto', name: 'Beto', role: 'personal', permissions: ['venta.cobrar'], mustChangePassword: false };
    await svc.manual();
    expect(events).toEqual([]);
    expect(backups(internal)).toHaveLength(2);
  });
});

describe('bitácora y log', () => {
  it('dicen quién respaldó y quién cambió la carpeta, sin rutas', async () => {
    const svc = make();
    await svc.setFolder(external);
    await svc.manual();
    removeDir(external);
    await svc.manual();
    await svc.useDefaultFolder();
    await make({ rename: async () => { throw busy('ENOSPC'); } }).manual().catch(() => undefined);
    expect(t.audited.map((e) => [e.action, e.operatorId])).toEqual([
      ['respaldo.carpeta', 'ana'], ['respaldo.manual', 'ana'], ['respaldo.manual', 'ana'], ['respaldo.carpeta', 'ana'],
    ]);
    expect(t.audited[1]!.data).toMatchObject({ archivo: expect.stringMatching(/^respaldo-.+-manual\.db$/) as string });
    expect(logged.join('\n')).toContain('ENOSPC');
    expect(logged.join('\n') + JSON.stringify(t.audited)).not.toContain(t.root);
  });
});
