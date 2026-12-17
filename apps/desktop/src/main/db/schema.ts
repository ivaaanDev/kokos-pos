// Esquema local (SQLite). Fuente de verdad de la caja; la nube es una réplica.
// Convenciones: ids UUID generados en la PC, fechas ISO-8601 en UTC, dinero en centavos (INTEGER).
// Columnas en snake_case (casing configurado en drizzle).
//
// Para cambiar el esquema: edita este archivo y corre `npm run db:generate -w @pos/desktop`.
// Nunca edites una migración ya publicada; crea una nueva.

import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/** Configuración de la pizzería y de esta PC (clave → valor). Nunca guarda contraseñas ni hashes. */
export const settings = sqliteTable('settings', {
  key: text().primaryKey(),
  value: text().notNull(),
  updatedAt: text().notNull(),
});

/** Sucursales del negocio (ADR-012, datos maestros). Cuál es la de esta caja lo dice `settings.branch_id`. */
export const branches = sqliteTable(
  'branches',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    /** Nombre en minúsculas y sin acentos (`normalizeText`): no se repite. */
    nameKey: text().notNull(),
    active: integer({ mode: 'boolean' }).notNull().default(true),
    createdAt: text().notNull(),
    updatedAt: text().notNull(),
  },
  (t) => [uniqueIndex('branches_name_key_uq').on(t.nameKey)],
);

/**
 * Usuarios del negocio (ADR-013): el mismo usuario entra en cualquier caja. Nada de esta tabla es de esta caja,
 * para que en la F3 pase a ser copia de la nube sin migrar datos. `password_hash` (scrypt) nunca sale de main.
 */
export const operators = sqliteTable('operators', {
  id: text().primaryKey(),
  name: text().notNull(),
  role: text({ enum: ['admin', 'personal'] }).notNull(),
  passwordHash: text().notNull(),
  /** Permisos marcados (solo personal). Se limpian con el catálogo de @pos/core al leerlos. */
  permissions: text({ mode: 'json' }).$type<string[]>().notNull(),
  active: integer({ mode: 'boolean' }).notNull().default(true),
  /** La siguiente vez que entre, main solo le deja cambiar su contraseña. */
  mustChangePassword: integer({ mode: 'boolean' }).notNull().default(false),
  createdAt: text().notNull(),
  updatedAt: text().notNull(),
});

/**
 * Intentos fallidos de entrar EN ESTA CAJA. Es estado local, no del negocio: vive aparte de `operators` para que
 * la copia de la nube (F3) no pise los contadores. Sin fila = cero intentos. Sobrevive a reiniciar la app.
 */
export const loginLocks = sqliteTable('login_locks', {
  operatorId: text().primaryKey().references(() => operators.id),
  /** Intentos fallidos seguidos. Vuelve a 0 al acertar o al vencer el bloqueo. */
  failedAttempts: integer().notNull().default(0),
  /** ISO en UTC. Mientras sea futura, el usuario no puede entrar en esta caja. */
  lockedUntil: text(),
});

/**
 * Bitácora (operación, ADR-013): quién hizo qué, en qué sucursal y en qué caja. Solo se agrega.
 * `operator_id` va sin llave foránea, como en Mostrador: el registro vale por sí solo.
 */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: text().primaryKey(),
    at: text().notNull(),
    branchId: text().notNull().references(() => branches.id),
    deviceId: text().notNull(),
    operatorId: text(),
    action: text().notNull(),
    entity: text(),
    entityId: text(),
    data: text({ mode: 'json' }).$type<Record<string, unknown>>(),
  },
  (t) => [index('audit_log_at_idx').on(t.at)],
);

// ---------------------------------------------------------------- catálogo (D1b)
// Datos maestros del negocio (ADR-013): UUID y `updated_at` para que en la F3 sean copia de la nube sin migrar datos.
// Nada se borra: se desactiva. Los nombres no se repiten dentro de su alcance (`name_key`, también los desactivados).

/** Entero y no negativo (centavos y contadores). `typeof` evita que un 12.5 se guarde como REAL. */
const nonNegativeInt = (column: string) => sql`typeof(${sql.raw(column)}) = 'integer' AND ${sql.raw(column)} >= 0`;

/** Categorías del menú. El emoji sale de `FOOD_EMOJI` (@pos/core); lo valida el contrato, no la base. */
export const categories = sqliteTable(
  'categories',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    nameKey: text().notNull(),
    emoji: text().notNull(),
    active: integer({ mode: 'boolean' }).notNull().default(true),
    createdAt: text().notNull(),
    updatedAt: text().notNull(),
  },
  (t) => [uniqueIndex('categories_name_key_uq').on(t.nameKey)],
);

/** Productos. Especialidades: las primeras `free_specialties` van gratis; cada una de más cuesta `extra_specialty_price_cents`. */
export const products = sqliteTable(
  'products',
  {
    id: text().primaryKey(),
    categoryId: text().notNull().references(() => categories.id),
    name: text().notNull(),
    nameKey: text().notNull(),
    priceCents: integer().notNull(),
    /** Cuenta solo en zonas que cobran por artículo. */
    chargesDelivery: integer({ mode: 'boolean' }).notNull().default(false),
    freeSpecialties: integer().notNull().default(0),
    extraSpecialtyPriceCents: integer().notNull().default(0),
    active: integer({ mode: 'boolean' }).notNull().default(true),
    createdAt: text().notNull(),
    updatedAt: text().notNull(),
  },
  (t) => [
    uniqueIndex('products_category_name_key_uq').on(t.categoryId, t.nameKey),
    check('products_price_ck', nonNegativeInt('price_cents')),
    check('products_extra_specialty_price_ck', nonNegativeInt('extra_specialty_price_cents')),
    check('products_free_specialties_ck', nonNegativeInt('free_specialties')),
  ],
);

/** Grupos de modificadores de una categoría. No cambian de categoría ni de bandera. Máximo uno de especialidades por categoría. */
export const modifierGroups = sqliteTable(
  'modifier_groups',
  {
    id: text().primaryKey(),
    categoryId: text().notNull().references(() => categories.id),
    name: text().notNull(),
    nameKey: text().notNull(),
    isSpecialty: integer({ mode: 'boolean' }).notNull().default(false),
    active: integer({ mode: 'boolean' }).notNull().default(true),
    createdAt: text().notNull(),
    updatedAt: text().notNull(),
  },
  (t) => [
    uniqueIndex('modifier_groups_category_name_key_uq').on(t.categoryId, t.nameKey),
    // Parcial: cuenta también un grupo de especialidades desactivado.
    uniqueIndex('modifier_groups_one_specialty_uq').on(t.categoryId).where(sql`is_specialty = 1`),
  ],
);

/** Modificadores de un grupo. No cambian de grupo. Los de un grupo de especialidades valen 0: se cobra el precio extra del producto. */
export const modifiers = sqliteTable(
  'modifiers',
  {
    id: text().primaryKey(),
    groupId: text().notNull().references(() => modifierGroups.id),
    name: text().notNull(),
    nameKey: text().notNull(),
    priceCents: integer().notNull(),
    active: integer({ mode: 'boolean' }).notNull().default(true),
    createdAt: text().notNull(),
    updatedAt: text().notNull(),
  },
  (t) => [
    uniqueIndex('modifiers_group_name_key_uq').on(t.groupId, t.nameKey),
    check('modifiers_price_ck', nonNegativeInt('price_cents')),
  ],
);

/** Zonas de envío de cada sucursal (ADR-012). La nota de domicilio nunca es obligatoria: no hay «requiere nota». */
export const deliveryZones = sqliteTable(
  'delivery_zones',
  {
    id: text().primaryKey(),
    branchId: text().notNull().references(() => branches.id),
    name: text().notNull(),
    nameKey: text().notNull(),
    costCents: integer().notNull(),
    chargeMode: text({ enum: ['per_trip', 'per_item'] }).notNull(),
    active: integer({ mode: 'boolean' }).notNull().default(true),
    createdAt: text().notNull(),
    updatedAt: text().notNull(),
  },
  (t) => [
    uniqueIndex('delivery_zones_branch_name_key_uq').on(t.branchId, t.nameKey),
    check('delivery_zones_cost_ck', nonNegativeInt('cost_cents')),
    check('delivery_zones_charge_mode_ck', sql`charge_mode IN ('per_trip', 'per_item')`),
  ],
);
