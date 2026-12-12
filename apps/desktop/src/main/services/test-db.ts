// Ayudas para las pruebas de los servicios: una base real en una carpeta temporal, con las migraciones de verdad.
// De Mostrador (services/test-db.ts), sin productos. La bitácora se guarda en memoria para revisarla.

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Role } from '@pos/core';
import { openDatabase, type OpenedDatabase } from '../db';
import { operators } from '../db/schema';
import type { Audit, AuditEntry } from './audit';
import { hashPassword } from './password';

export const MIGRATIONS = fileURLToPath(new URL('../../../drizzle', import.meta.url));

export interface TestDb extends OpenedDatabase {
  readonly root: string;
  readonly audit: Audit;
  /** Lo que se escribió en la bitácora, en orden. */
  readonly audited: AuditEntry[];
  cleanup(): void;
}

export const makeTestRoot = (): string => mkdtempSync(join(tmpdir(), 'kokos-svc-'));

/**
 * Borra una carpeta temporal. Antes hay que cerrar TODAS las conexiones de SQLite que tenga abiertas:
 * Windows no deja borrar un archivo abierto. Los reintentos son solo red de seguridad (antivirus, indexador).
 */
export const removeDir = (dir: string): void => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
};

let template: Buffer | null = null;

/** Una base ya migrada, hecha una sola vez por archivo de pruebas: copiarla es más barato que migrar cada vez. */
function migratedTemplate(): Buffer {
  if (template) return template;
  const root = makeTestRoot();
  try {
    const file = join(root, 'caja.db');
    openDatabase(file, MIGRATIONS, join(root, 'respaldos')).sqlite.close(); // al cerrar, el WAL queda dentro del archivo
    template = readFileSync(file);
  } finally {
    removeDir(root);
  }
  return template;
}

/** Abre una base real en `root` (una carpeta nueva si no se da). `cleanup()` cierra la conexión y borra la carpeta. */
export function openTestDb(root = makeTestRoot()): TestDb {
  let opened: OpenedDatabase;
  const file = join(root, 'caja.db');
  try {
    if (!existsSync(file)) writeFileSync(file, migratedTemplate());
    opened = openDatabase(file, MIGRATIONS, join(root, 'respaldos'));
  } catch (err) {
    removeDir(root);
    throw err;
  }
  const audited: AuditEntry[] = [];
  return {
    ...opened,
    root,
    audit: (entry) => { audited.push(entry); },
    audited,
    cleanup() {
      try { opened.sqlite.close(); } catch { /* ya cerrada */ }
      removeDir(root);
    },
  };
}

let counter = 0;

/** scrypt es lento a propósito: la misma contraseña de prueba se calcula una sola vez. */
const hashes = new Map<string, Promise<string>>();
export const testHash = (password: string): Promise<string> => {
  let hash = hashes.get(password);
  if (!hash) hashes.set(password, (hash = hashPassword(password)));
  return hash;
};

export const TEST_PASSWORD = 'clave-segura-1';

export async function seedOperator(
  db: OpenedDatabase['db'],
  input: { name?: string; role?: Role; password?: string; permissions?: string[]; active?: boolean; mustChangePassword?: boolean } = {},
) {
  const at = '2026-12-01T12:00:00.000Z';
  return db.insert(operators).values({
    id: crypto.randomUUID(),
    name: input.name ?? `Usuario ${++counter}`,
    role: input.role ?? 'personal',
    passwordHash: await testHash(input.password ?? TEST_PASSWORD),
    permissions: input.permissions ?? [],
    active: input.active ?? true,
    mustChangePassword: input.mustChangePassword ?? false,
    createdAt: at,
    updatedAt: at,
  }).returning().get();
}
