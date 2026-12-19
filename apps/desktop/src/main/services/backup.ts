// Respaldos (E5). De Mostrador (services/backup.ts). Siempre con la API de respaldo en línea de SQLite (`.backup()`),
// nunca copiando el archivo con el WAL abierto. Dos copias por respaldo:
//   1. interna, en `<datos>\respaldos` (junto a los de antes de migrar, que usan otro prefijo y no se rotan);
//   2. externa, fuera de los datos de la app: la carpeta elegida o, por omisión, Documentos\KokosPOS\Respaldos.
// Si la carpeta elegida no está (USB desconectada), se usa la de por omisión y se avisa. Nunca se vuelve a crear.
// Nada de esto detiene la caja: es asíncrono y un fallo solo deja un aviso.
// En el log y la bitácora no van rutas: llevan el nombre del usuario de Windows.

import Database from 'better-sqlite3';
import { copyFile, open, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { BACKUP_KEEP, backupDue, can } from '@pos/core';
import type { BackupReason, BackupStatus, CurrentOperator } from '@pos/contracts';
import { fileStamp, isBusyError, type Db } from '../db';
import { PosError } from '../errors';
import type { Logger } from '../log';
import { makePrivateDir, makePrivateFile } from '../private-files';
import type { Audit } from './audit';
import { deleteSetting, getSetting, setSetting } from './settings';
import { currentBranch } from './station';

const PREFIX = 'respaldo-';
export const CHECK_MS = 30 * 60_000;

interface Last {
  readonly createdAt: string;
  readonly bytes: number;
  readonly reason: BackupReason;
  /** Dónde quedó la copia externa, o null si no se pudo hacer. */
  readonly folder: string | null;
  /** La carpeta elegida en ese momento, si había. */
  readonly wanted: string | null;
}

export interface BackupDeps {
  readonly sqlite: Database.Database;
  readonly db: Db;
  readonly session: { current(): CurrentOperator | null };
  readonly audit: Audit;
  readonly log: Pick<Logger, 'info' | 'warn' | 'error'>;
  readonly emit: (status: BackupStatus) => void;
  /** Carpeta interna (datos de la app). */
  readonly dir: string;
  /** Carpeta externa por omisión (Documentos\KokosPOS\Respaldos). */
  readonly defaultFolder: string;
  /** Carpeta de los datos de la app: no se acepta una carpeta externa dentro de ella. */
  readonly dataDir: string;
  readonly now?: () => number;
  /** Renombra un archivo. Solo lo cambian las pruebas. */
  readonly rename?: (from: string, to: string) => Promise<void>;
  /** Espera entre intentos cuando OneDrive o el antivirus tienen el archivo. */
  readonly retryDelayMs?: number;
}

export class BackupService {
  readonly #now: () => number;
  #timer: NodeJS.Timeout | undefined;
  #running: Promise<string> | null = null;
  #failed = false;
  #stopped = false;

  constructor(private readonly deps: BackupDeps) {
    this.#now = deps.now ?? Date.now;
  }

  /** «Respaldar ahora». La bitácora dice quién lo pidió, aunque se haya juntado con el automático. */
  async manual(): Promise<BackupStatus> {
    const operatorId = this.deps.session.current()?.id ?? null;
    let name: string;
    try {
      name = await this.#start('manual');
    } catch {
      throw new PosError('CONFLICTO', 'No se pudo hacer el respaldo. Revisa que haya espacio en el disco e intenta otra vez.');
    }
    this.deps.audit({ action: 'respaldo.manual', operatorId, data: { archivo: name, bytes: this.#last()?.bytes ?? null } });
    return this.status();
  }

  /**
   * Para la E3: se llama justo después de confirmar la transacción del corte, sin esperarla. Nunca lanza.
   * Si ya hay un respaldo en curso, espera y hace otro: ese pudo empezar antes del corte.
   */
  afterCorte(): void {
    const current = this.#running;
    void (async () => {
      await current?.catch(() => undefined);
      await this.#start('corte');
    })().catch(() => undefined); // #start ya lo registró
  }

  /** Respaldo automático si falta el del día de negocio. Revisa al arrancar y cada 30 minutos. */
  scheduleDaily(): void {
    this.#checkDaily();
    this.#timer = setInterval(() => this.#checkDaily(), CHECK_MS);
    this.#timer.unref();
  }

  /** La base se cierra enseguida: lo que esté en curso ya no la usa. Al reabrir se hace el que faltó. */
  stop(): void {
    this.#stopped = true;
    clearInterval(this.#timer);
  }

  async status(): Promise<BackupStatus> {
    const custom = getSetting(this.deps.db, 'backup_secondary_dir');
    const last = this.#last();
    const available = custom !== null && await isWritableDir(custom);
    // Tras la espera la base pudo cerrarse: aquí ya no se lee.
    return {
      last: last && { createdAt: last.createdAt, bytes: last.bytes, reason: last.reason },
      // Donde caería un respaldo AHORA, no donde cayó el último: al cambiar de carpeta no se queda la vieja.
      folder: available ? custom : this.deps.defaultFolder,
      customFolder: custom,
      warning: this.#warning(custom, available, last),
    };
  }

  /** Debe existir, poder escribirse y estar fuera de los datos de la app. */
  async setFolder(folder: string): Promise<BackupStatus> {
    const operatorId = this.deps.session.current()?.id ?? null;
    const target = resolve(folder);
    if (isInside(resolve(this.deps.dataDir), target)) {
      throw new PosError('VALIDACION', "Elige una carpeta fuera de los datos de Koko's POS.");
    }
    if (!await isWritableDir(target)) throw new PosError('VALIDACION', 'No se puede guardar en esa carpeta. Elige otra.');
    setSetting(this.deps.db, 'backup_secondary_dir', target, this.#iso());
    this.deps.audit({ action: 'respaldo.carpeta', operatorId, data: { carpeta: 'elegida' } });
    return this.#publish();
  }

  useDefaultFolder(): Promise<BackupStatus> {
    deleteSetting(this.deps.db, 'backup_secondary_dir');
    this.deps.audit({ action: 'respaldo.carpeta', operatorId: this.deps.session.current()?.id ?? null, data: { carpeta: 'por omisión' } });
    return this.#publish();
  }

  #checkDaily(): void {
    try {
      // Sin sucursal la base está vacía: si contara, el primer día de trabajo se quedaría sin respaldo.
      if (this.#stopped || currentBranch(this.deps.db) === null) return;
      if (backupDue(this.#last()?.createdAt ?? null, this.#iso())) this.#start('auto').catch(() => undefined);
    } catch (err) {
      this.deps.log.error(`[respaldo] no se pudo revisar si toca: ${errorCode(err)}`);
    }
  }

  /** Un respaldo a la vez: si ya hay uno en curso, se usa ese. Devuelve el nombre del archivo. */
  #start(reason: BackupReason): Promise<string> {
    this.#running ??= this.#run(reason).finally(() => { this.#running = null; });
    return this.#running;
  }

  async #run(reason: BackupReason): Promise<string> {
    const { dir, sqlite, db, log } = this.deps;
    const createdAt = this.#iso();
    const name = `${PREFIX}${fileStamp(new Date(createdAt))}-${reason}.db`;
    try {
      if (this.#stopped) throw new Error('La app se está cerrando.');
      makePrivateDir(dir);
      await removeLeftovers(dir);
      const file = join(dir, name);
      const tmp = `${file}.tmp`;
      try {
        await sqlite.backup(tmp);
        makePrivateFile(tmp);
        const checkMs = verifyBackup(tmp);
        await this.#rename(tmp, file);
        log.info(`[respaldo] ${name} revisado en ${checkMs} ms`);
      } catch (err) {
        await removeTmp(tmp);
        throw err;
      }
      await rotate(dir);

      // La copia externa sale del archivo ya cerrado y verificado.
      const wanted = this.#stopped ? null : getSetting(db, 'backup_secondary_dir');
      const folder = await this.#copyOut(file, name, wanted);
      const { size: bytes } = await stat(file);
      if (!this.#stopped) {
        const last: Last = { createdAt, bytes, reason, folder, wanted };
        setSetting(db, 'backup_last', JSON.stringify(last), createdAt);
      }
      this.#failed = false;
      const where = folder === null ? 'sin copia externa' : folder === wanted ? 'carpeta elegida' : 'carpeta por omisión';
      log.info(`[respaldo] ${name} listo (${bytes} bytes, ${where})`);
      await this.#publishQuiet();
      return name;
    } catch (err) {
      this.#failed = true;
      log.error(`[respaldo] ${reason} falló: ${errorCode(err)}`);
      await this.#publishQuiet();
      throw err;
    }
  }

  /** Devuelve la carpeta donde quedó, o null si no se pudo en ninguna. */
  async #copyOut(file: string, name: string, wanted: string | null): Promise<string | null> {
    if (wanted !== null && await isWritableDir(wanted)) {
      try {
        await this.#copyTo(wanted, file, name);
        return wanted;
      } catch (err) {
        this.deps.log.warn(`[respaldo] la carpeta elegida falló: ${errorCode(err)}`);
      }
    }
    const { defaultFolder } = this.deps;
    try {
      makePrivateDir(defaultFolder);
      await this.#copyTo(defaultFolder, file, name);
      return defaultFolder;
    } catch (err) {
      this.deps.log.warn(`[respaldo] la carpeta por omisión falló: ${errorCode(err)}`);
      return null;
    }
  }

  /** Copia a `.tmp`, la baja a disco y renombra: nunca queda un respaldo a medias con nombre de respaldo. */
  async #copyTo(folder: string, file: string, name: string): Promise<void> {
    await removeLeftovers(folder);
    const target = join(folder, name);
    const tmp = `${target}.tmp`;
    try {
      await copyFile(file, tmp);
      makePrivateFile(tmp);
      await this.#retry(() => syncFile(tmp)); // por si jalan la USB justo después
      await this.#rename(tmp, target);
    } catch (err) {
      await removeTmp(tmp);
      throw err;
    }
    await rotate(folder);
  }

  #rename(from: string, to: string): Promise<void> {
    return this.#retry(() => (this.deps.rename ?? rename)(from, to));
  }

  /** Como `retryBusy` de la base (A2), pero sin detener a main mientras espera. */
  async #retry(op: () => Promise<void>, retries = 3): Promise<void> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await op();
      } catch (err) {
        if (attempt >= retries || !isBusyError(err)) throw err;
        await new Promise((done) => setTimeout(done, this.deps.retryDelayMs ?? 200));
      }
    }
  }

  #warning(custom: string | null, available: boolean, last: Last | null): string | null {
    const { defaultFolder } = this.deps;
    if (this.#failed) return 'El último intento de respaldo falló. Revisa que haya espacio en el disco e intenta otra vez.';
    if (custom !== null && !available) {
      return `La carpeta que elegiste no está disponible: ${custom}. Mientras tanto, los respaldos se guardan en ${defaultFolder}.`;
    }
    if (last && last.folder === null) return "El último respaldo solo quedó dentro de los datos de Koko's POS. Elige otra carpeta e intenta otra vez.";
    if (last && custom !== null && last.wanted === custom && last.folder !== custom) {
      return `El último respaldo no se pudo guardar en la carpeta que elegiste. Quedó en ${defaultFolder}.`;
    }
    return null;
  }

  #last(): Last | null {
    const raw = getSetting(this.deps.db, 'backup_last');
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as Last;
    } catch {
      return null;
    }
  }

  #iso(): string {
    return new Date(this.#now()).toISOString();
  }

  async #publish(): Promise<BackupStatus> {
    const status = await this.status();
    if (this.#stopped) return status;
    // Trae rutas: solo le llega a quien puede ver la pantalla.
    const operator = this.deps.session.current();
    if (operator && can(operator, 'config.admin')) this.deps.emit(status);
    return status;
  }

  /** Avisar a la pantalla no puede convertir en fallo un respaldo que sí se hizo. */
  async #publishQuiet(): Promise<void> {
    if (this.#stopped) return;
    try {
      await this.#publish();
    } catch (err) {
      this.deps.log.warn(`[respaldo] no se pudo avisar a la ventana: ${errorCode(err)}`);
    }
  }
}

/**
 * La copia debe abrir y pasar `integrity_check`; si no, no es un respaldo. Se abre de escritura SOLO para dejarla en modo
 * `delete`: así es un único archivo (sin `-wal` ni `-shm`) y restaurarla es reemplazar un archivo. No cambia datos.
 * Devuelve lo que tardó en milisegundos: en ese rato main no atiende nada más.
 */
export function verifyBackup(file: string): number {
  const started = performance.now();
  const copy = new Database(file);
  try {
    copy.pragma('journal_mode = delete');
    const rows = copy.pragma('integrity_check') as Array<{ integrity_check: string }>;
    if (rows.length !== 1 || rows[0]?.integrity_check !== 'ok') {
      throw Object.assign(new Error('El respaldo no pasó la revisión de integridad.'), { code: 'INTEGRIDAD' });
    }
  } finally {
    copy.close();
  }
  return Math.round(performance.now() - started);
}

/** Existe y se puede escribir. No la crea: una USB desconectada no debe recrear su ruta en otro disco. */
async function isWritableDir(folder: string): Promise<boolean> {
  try {
    if (!(await stat(folder)).isDirectory()) return false;
    const probe = join(folder, `.kokos-prueba-${crypto.randomUUID()}.tmp`);
    await writeFile(probe, '');
    await unlink(probe);
    return true;
  } catch {
    return false;
  }
}

function isInside(parent: string, target: string): boolean {
  const rel = relative(parent, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

async function syncFile(file: string): Promise<void> {
  const handle = await open(file, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Conserva los últimos BACKUP_KEEP `respaldo-*.db`; no toca ningún otro archivo. */
async function rotate(folder: string): Promise<void> {
  const files = (await readdir(folder)).filter((f) => f.startsWith(PREFIX) && f.endsWith('.db')).sort().reverse();
  for (const old of files.slice(BACKUP_KEEP)) await removeQuiet(join(folder, old));
}

/** Lo que dejó a medias un apagón: `respaldo-….db.tmp`, con su `-wal`, `-shm` o `-journal`. */
async function removeLeftovers(folder: string): Promise<void> {
  const files = (await readdir(folder)).filter((f) => f.startsWith(PREFIX) && /\.db\.tmp(-wal|-shm|-journal)?$/.test(f));
  for (const file of files) await removeQuiet(join(folder, file));
}

async function removeTmp(tmp: string): Promise<void> {
  for (const suffix of ['', '-wal', '-shm', '-journal']) await removeQuiet(`${tmp}${suffix}`);
}

async function removeQuiet(file: string): Promise<void> {
  try {
    await rm(file, { force: true });
  } catch {
    // Ocupado por OneDrive o el antivirus: se borra en el siguiente respaldo.
  }
}

/** Solo el código: el mensaje de un error de archivo trae la ruta completa. */
function errorCode(err: unknown): string {
  if (!(err instanceof Error)) return 'desconocido';
  return (err as NodeJS.ErrnoException).code ?? err.name;
}
