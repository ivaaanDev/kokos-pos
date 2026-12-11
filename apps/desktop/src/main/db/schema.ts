// Esquema local (SQLite). Fuente de verdad de la caja; la nube es una réplica.
// Convenciones: ids UUID generados en la PC, fechas ISO-8601 en UTC, dinero en centavos (INTEGER).
// Columnas en snake_case (casing configurado en drizzle).
//
// Para cambiar el esquema: edita este archivo y corre `npm run db:generate -w @pos/desktop`.
// Nunca edites una migración ya publicada; crea una nueva.

import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** Configuración de la pizzería y de esta PC (clave → valor). */
export const settings = sqliteTable('settings', {
  key: text().primaryKey(),
  value: text().notNull(),
  updatedAt: text().notNull(),
});
