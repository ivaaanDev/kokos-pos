// Esquema local (SQLite). Fuente de verdad de la caja; la nube es una réplica.
// Convenciones: ids UUID generados en la PC, fechas ISO-8601 en UTC, dinero en centavos (INTEGER).
// Columnas en snake_case (casing configurado en drizzle).
//
// Para cambiar el esquema: edita este archivo y corre `npm run db:generate -w @pos/desktop`.
// Nunca edites una migración ya publicada; crea una nueva.

import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** Configuración de la pizzería y de esta PC (clave → valor). Nunca guarda contraseñas ni hashes. */
export const settings = sqliteTable('settings', {
  key: text().primaryKey(),
  value: text().notNull(),
  updatedAt: text().notNull(),
});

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
