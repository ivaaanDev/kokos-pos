// Ayudas para las pruebas de los servicios: una base real en una carpeta temporal, con las migraciones de verdad.
// De Mostrador (services/test-db.ts). Los productos son los del catálogo de Koko's (D1b). La bitácora se guarda en memoria para revisarla.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeText, type DeliveryMode, type Role } from '@pos/core';
import { openDatabase, type OpenedDatabase } from '../db';
import { branches, cashSessions, categories, deliveryZones, modifierGroups, modifiers, operators, products } from '../db/schema';
import type { Audit, AuditEntry } from './audit';
import { hashPassword } from './password';
import { setSetting } from './settings';
import { ensureDeviceId, requireStation, type Station } from './station';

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

/** Una carpeta con solo las primeras `count` migraciones, para abrir una base de una versión anterior. De Mostrador. */
export function migrationsUpTo(count: number, root: string): string {
  const folder = join(root, `migraciones-hasta-${count}`);
  mkdirSync(join(folder, 'meta'), { recursive: true });
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')) as { entries: Array<{ tag: string }> };
  journal.entries = journal.entries.slice(0, count);
  writeFileSync(join(folder, 'meta', '_journal.json'), JSON.stringify(journal));
  for (const entry of journal.entries) cpSync(join(MIGRATIONS, `${entry.tag}.sql`), join(folder, `${entry.tag}.sql`));
  return folder;
}

/** Deja la caja con su device_id y su sucursal, sin pasar por la configuración inicial ni escribir en la bitácora. */
export function seedBranch(db: OpenedDatabase['db'], name = 'Centro'): Station {
  const at = '2026-12-01T12:00:00.000Z';
  const branchId = crypto.randomUUID();
  db.insert(branches).values({ id: branchId, name, nameKey: normalizeText(name), createdAt: at, updatedAt: at }).run();
  setSetting(db, 'branch_id', branchId, at);
  return { branchId, deviceId: ensureDeviceId(db) };
}

/** Deja la caja abierta, sin pasar por el servicio ni escribir en la bitácora. El fondo alcanza para cualquier reembolso. */
export function seedCash(db: OpenedDatabase['db'], openingCents = 1_000_000): string {
  const id = crypto.randomUUID();
  db.insert(cashSessions).values({
    id, ...requireStation(db), businessDate: '2026-12-01', openingCents, openedBy: 'rosa', openedAt: '2026-12-01T12:00:00.000Z',
  }).run();
  return id;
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

// ---------------------------------------------------------------- catálogo (D1b), sin pasar por el servicio ni la bitácora

const SEED_AT = '2026-12-01T12:00:00.000Z';

export function seedCategory(db: OpenedDatabase['db'], input: { name?: string; emoji?: string; active?: boolean } = {}) {
  const name = input.name ?? `Categoría ${++counter}`;
  return db.insert(categories).values({
    id: crypto.randomUUID(), name, nameKey: normalizeText(name), emoji: input.emoji ?? '🍕', active: input.active ?? true, createdAt: SEED_AT, updatedAt: SEED_AT,
  }).returning().get();
}

export function seedProduct(
  db: OpenedDatabase['db'],
  input: { categoryId: string; name?: string; priceCents?: number; chargesDelivery?: boolean; freeSpecialties?: number; extraSpecialtyPriceCents?: number; active?: boolean },
) {
  const name = input.name ?? `Producto ${++counter}`;
  return db.insert(products).values({
    id: crypto.randomUUID(),
    categoryId: input.categoryId,
    name,
    nameKey: normalizeText(name),
    priceCents: input.priceCents ?? 10000,
    chargesDelivery: input.chargesDelivery ?? false,
    freeSpecialties: input.freeSpecialties ?? 0,
    extraSpecialtyPriceCents: input.extraSpecialtyPriceCents ?? 0,
    active: input.active ?? true,
    createdAt: SEED_AT,
    updatedAt: SEED_AT,
  }).returning().get();
}

export function seedGroup(db: OpenedDatabase['db'], input: { categoryId: string; name?: string; isSpecialty?: boolean; active?: boolean }) {
  const name = input.name ?? `Grupo ${++counter}`;
  return db.insert(modifierGroups).values({
    id: crypto.randomUUID(), categoryId: input.categoryId, name, nameKey: normalizeText(name), isSpecialty: input.isSpecialty ?? false,
    active: input.active ?? true, createdAt: SEED_AT, updatedAt: SEED_AT,
  }).returning().get();
}

export function seedModifier(db: OpenedDatabase['db'], input: { groupId: string; name?: string; priceCents?: number; active?: boolean }) {
  const name = input.name ?? `Opción ${++counter}`;
  return db.insert(modifiers).values({
    id: crypto.randomUUID(), groupId: input.groupId, name, nameKey: normalizeText(name), priceCents: input.priceCents ?? 0,
    active: input.active ?? true, createdAt: SEED_AT, updatedAt: SEED_AT,
  }).returning().get();
}

export function seedZone(
  db: OpenedDatabase['db'],
  input: { branchId: string; name?: string; costCents?: number; chargeMode?: DeliveryMode; active?: boolean },
) {
  const name = input.name ?? `Zona ${++counter}`;
  return db.insert(deliveryZones).values({
    id: crypto.randomUUID(), branchId: input.branchId, name, nameKey: normalizeText(name), costCents: input.costCents ?? 4000,
    chargeMode: input.chargeMode ?? 'per_trip', active: input.active ?? true, createdAt: SEED_AT, updatedAt: SEED_AT,
  }).returning().get();
}
