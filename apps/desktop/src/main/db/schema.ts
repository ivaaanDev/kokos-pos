// Esquema local (SQLite). Fuente de verdad de la caja; la nube es una réplica.
// Convenciones: ids UUID generados en la PC, fechas ISO-8601 en UTC, dinero en centavos (INTEGER).
// Columnas en snake_case (casing configurado en drizzle).
//
// Para cambiar el esquema: edita este archivo y corre `npm run db:generate -w @pos/desktop`.
// Nunca edites una migración ya publicada; crea una nueva.

import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { CASH_MOVEMENT_TYPES, OUTFLOW_KINDS, PAYMENT_KINDS, PAYMENT_METHODS, SERVICE_TYPES, type CashSnapshot } from '@pos/core';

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

// ---------------------------------------------------------------- pedido (D2)
// Operación de esta caja (ADR-013): las cuatro tablas llevan sucursal y caja. Los nombres y precios van congelados.
// Los ids del catálogo y de usuarios van sin llave foránea, como en la bitácora: el pedido vale por sí solo y la F3 puede
// reemplazar el catálogo. El total, el saldo y los estados no se guardan: los calcula @pos/core (order.ts).

/** Pedido: venta, comanda, mesa o encargo. Es encargo si tiene `scheduled_for`. */
export const orders = sqliteTable(
  'orders',
  {
    id: text().primaryKey(),
    branchId: text().notNull().references(() => branches.id),
    deviceId: text().notNull(),
    /** Día en que se tomó, en la hora de la pizzería (AAAA-MM-DD). */
    businessDate: text().notNull(),
    /** Se cuenta por caja y por día. */
    folio: integer().notNull(),
    serviceType: text({ enum: SERVICE_TYPES }).notNull(),
    /** El cliente o, en comer aquí, «Mesa o nombre». */
    customerName: text().notNull(),
    deliveryAddress: text(),
    note: text(),
    /** Fecha y hora de entrega de un encargo (ISO UTC). */
    scheduledFor: text(),
    /** Solo encargos. */
    deliveredAt: text(),
    cancelledAt: text(),
    cancelReason: text(),
    /** Quién tomó la orden. */
    operatorId: text().notNull(),
    /** Sube con cada edición que cocina debe conocer. */
    kitchenRevision: integer().notNull().default(0),
    createdAt: text().notNull(),
    updatedAt: text().notNull(),
  },
  (t) => [
    uniqueIndex('orders_device_date_folio_uq').on(t.deviceId, t.businessDate, t.folio),
    check('orders_folio_ck', sql`typeof(folio) = 'integer' AND folio >= 1`),
    check('orders_service_type_ck', sql`service_type IN ('dine_in', 'pickup', 'delivery')`),
    check('orders_address_ck', sql`delivery_address IS NULL OR service_type = 'delivery'`),
    check('orders_delivered_ck', sql`delivered_at IS NULL OR scheduled_for IS NOT NULL`),
    check('orders_cancelled_ck', sql`(cancelled_at IS NULL) = (cancel_reason IS NULL)`),
  ],
);

/**
 * Renglones. El envío es un renglón más (`kind = 'delivery'`), uno como máximo: ahí, y solo ahí, vive la zona.
 * Un producto congela lo que hace falta para volver a calcularlo sin mirar el catálogo.
 */
export const orderItems = sqliteTable(
  'order_items',
  {
    id: text().primaryKey(),
    orderId: text().notNull().references(() => orders.id),
    branchId: text().notNull().references(() => branches.id),
    deviceId: text().notNull(),
    position: integer().notNull(),
    kind: text({ enum: ['product', 'delivery'] }).notNull(),
    productId: text(),
    zoneId: text(),
    name: text().notNull(),
    /** Piezas; en el envío, cuántos se cobraron (puede ser 0). */
    quantity: integer().notNull(),
    /** Precio base de una pieza, sin modificadores; en el envío, el costo de la zona. */
    unitPriceCents: integer().notNull(),
    /** El renglón completo, con modificadores y cantidad. */
    amountCents: integer().notNull(),
    chargesDelivery: integer({ mode: 'boolean' }),
    freeSpecialties: integer(),
    extraSpecialtyPriceCents: integer(),
    chargeMode: text({ enum: ['per_trip', 'per_item'] }),
    note: text(),
  },
  (t) => [
    uniqueIndex('order_items_order_position_uq').on(t.orderId, t.position),
    uniqueIndex('order_items_one_delivery_uq').on(t.orderId).where(sql`kind = 'delivery'`),
    check('order_items_quantity_ck', nonNegativeInt('quantity')),
    check('order_items_unit_price_ck', nonNegativeInt('unit_price_cents')),
    check('order_items_amount_ck', nonNegativeInt('amount_cents')),
    check('order_items_kind_ck', sql`(
      kind = 'product' AND quantity >= 1 AND product_id IS NOT NULL AND zone_id IS NULL AND charge_mode IS NULL
      AND charges_delivery IS NOT NULL AND ${nonNegativeInt('free_specialties')} AND ${nonNegativeInt('extra_specialty_price_cents')}
    ) OR (
      kind = 'delivery' AND zone_id IS NOT NULL AND charge_mode IS NOT NULL AND charge_mode IN ('per_trip', 'per_item') AND product_id IS NULL
      AND charges_delivery IS NULL AND free_specialties IS NULL AND extra_specialty_price_cents IS NULL AND note IS NULL
    )`),
  ],
);

/** Modificadores de un renglón. `price_cents` es lo que se cobró en una pieza: 0 en una especialidad gratis. */
export const orderItemModifiers = sqliteTable(
  'order_item_modifiers',
  {
    id: text().primaryKey(),
    itemId: text().notNull().references(() => orderItems.id),
    branchId: text().notNull().references(() => branches.id),
    deviceId: text().notNull(),
    position: integer().notNull(),
    modifierId: text().notNull(),
    name: text().notNull(),
    isSpecialty: integer({ mode: 'boolean' }).notNull(),
    priceCents: integer().notNull(),
  },
  (t) => [
    uniqueIndex('order_item_modifiers_item_position_uq').on(t.itemId, t.position),
    check('order_item_modifiers_price_ck', nonNegativeInt('price_cents')),
  ],
);

/**
 * Una caja abierta, de que se abre a que se cierra su corte. No es un día: puede pasar de medianoche o haber varias en uno.
 * Una sola abierta por equipo. Cerrada ya no cambia: lo cuidan los triggers de la migración 0008, que no están en el snapshot
 * de Drizzle (TRAMPAS).
 */
export const cashSessions = sqliteTable(
  'cash_sessions',
  {
    id: text().primaryKey(),
    branchId: text().notNull().references(() => branches.id),
    deviceId: text().notNull(),
    /** Día en que se abrió, en la hora de la pizzería (AAAA-MM-DD). */
    businessDate: text().notNull(),
    /** Lo que se contó al abrir. Puede ser 0. */
    openingCents: integer().notNull(),
    openedBy: text().notNull(),
    openedAt: text().notNull(),
    /** Cuándo se empezó a contar para cerrarla. El cajón se abre solo esa vez. */
    countStartedAt: text(),
    closedBy: text(),
    closedAt: text(),
    countedCents: integer(),
    expectedCents: integer(),
    /** La foto del corte, completa. No se recalcula. */
    cutSummary: text({ mode: 'json' }).$type<CashSnapshot>(),
  },
  (t) => [
    uniqueIndex('cash_sessions_one_open_uq').on(t.deviceId).where(sql`closed_at IS NULL`),
    check('cash_sessions_opening_ck', nonNegativeInt('opening_cents')),
    check('cash_sessions_closed_ck', sql`(
      closed_at IS NULL AND closed_by IS NULL AND counted_cents IS NULL AND expected_cents IS NULL AND cut_summary IS NULL
    ) OR (
      closed_at IS NOT NULL AND closed_by IS NOT NULL AND ${nonNegativeInt('counted_cents')} AND typeof(expected_cents) = 'integer' AND cut_summary IS NOT NULL
    )`),
  ],
);

/** Entradas y salidas de efectivo que no son ventas. Solo se agregan (triggers de la 0008): un error se corrige con el movimiento contrario. */
export const cashMovements = sqliteTable(
  'cash_movements',
  {
    id: text().primaryKey(),
    cashSessionId: text().notNull().references(() => cashSessions.id),
    branchId: text().notNull().references(() => branches.id),
    deviceId: text().notNull(),
    type: text({ enum: CASH_MOVEMENT_TYPES }).notNull(),
    /** Solo en salidas. */
    kind: text({ enum: OUTFLOW_KINDS }),
    amountCents: integer().notNull(),
    reason: text().notNull(),
    operatorId: text().notNull(),
    createdAt: text().notNull(),
  },
  (t) => [
    index('cash_movements_session_idx').on(t.cashSessionId, t.createdAt),
    check('cash_movements_kind_ck', sql`(type = 'entrada' AND kind IS NULL) OR (type = 'salida' AND kind IS NOT NULL AND kind IN ('gasto', 'sueldo', 'retiro'))`),
    check('cash_movements_amount_ck', sql`typeof(amount_cents) = 'integer' AND amount_cents > 0`),
    check('cash_movements_reason_ck', sql`length(reason) BETWEEN 1 AND 120`),
  ],
);

/**
 * Pagos y reembolsos de un pedido, de 0 a n. El importe siempre es positivo; `kind` dice si entra o sale. De un pago solo pueden
 * cambiar `method` y `received_cents`, al corregirlo (trigger de la migración 0010; ver `paymentCorrections`).
 */
export const payments = sqliteTable(
  'payments',
  {
    id: text().primaryKey(),
    orderId: text().notNull().references(() => orders.id),
    branchId: text().notNull().references(() => branches.id),
    deviceId: text().notNull(),
    kind: text({ enum: PAYMENT_KINDS }).notNull(),
    method: text({ enum: PAYMENT_METHODS }).notNull(),
    amountCents: integer().notNull(),
    /** Con cuánto pagó, solo en efectivo. El cambio es la diferencia. */
    receivedCents: integer(),
    /**
     * En un reembolso, el pago que devuelve. Varios reembolsos de un pago nunca suman más que él: lo revisa OrderService
     * dentro de la transacción.
     */
    refundOf: text().references((): AnySQLiteColumn => payments.id),
    /** La caja abierta en que entró o salió. Solo es null en los anteriores a la migración 0008: no cuentan en ningún corte. */
    cashSessionId: text().references(() => cashSessions.id),
    /** Quién lo cobró. */
    operatorId: text().notNull(),
    createdAt: text().notNull(),
  },
  (t) => [
    index('payments_order_idx').on(t.orderId),
    index('payments_created_at_idx').on(t.createdAt),
    index('payments_cash_session_idx').on(t.cashSessionId),
    check('payments_kind_ck', sql`kind IN ('payment', 'refund')`),
    check('payments_method_ck', sql`method IN ('cash', 'card', 'transfer')`),
    check('payments_amount_ck', sql`typeof(amount_cents) = 'integer' AND amount_cents > 0`),
    check('payments_received_ck', sql`received_cents IS NULL OR (kind = 'payment' AND method = 'cash' AND typeof(received_cents) = 'integer' AND received_cents >= amount_cents)`),
  ],
);

/**
 * Cada vez que se corrigió el método de un pago. Solo se agrega (triggers de la 0010). Con la hora del corte de su caja se sabe
 * cómo quedó ese pago en la foto (HistoryService).
 */
export const paymentCorrections = sqliteTable(
  'payment_corrections',
  {
    id: text().primaryKey(),
    paymentId: text().notNull().references(() => payments.id),
    branchId: text().notNull().references(() => branches.id),
    deviceId: text().notNull(),
    fromMethod: text({ enum: PAYMENT_METHODS }).notNull(),
    toMethod: text({ enum: PAYMENT_METHODS }).notNull(),
    /** Lo que decía el pago en «recibido»: al corregirlo se borra. */
    fromReceivedCents: integer(),
    reason: text().notNull(),
    operatorId: text().notNull(),
    createdAt: text().notNull(),
  },
  (t) => [
    index('payment_corrections_payment_idx').on(t.paymentId, t.createdAt),
    check('payment_corrections_method_ck', sql`from_method IN ('cash', 'card', 'transfer') AND to_method IN ('cash', 'card', 'transfer') AND from_method <> to_method`),
    check('payment_corrections_received_ck', sql`from_received_cents IS NULL OR (from_method = 'cash' AND typeof(from_received_cents) = 'integer' AND from_received_cents > 0)`),
    check('payment_corrections_reason_ck', sql`length(reason) BETWEEN 1 AND 120`),
  ],
);

/**
 * Cada papel de un pedido que se mandó a la impresora, para saber si ya salió aunque la app se reinicie (ADR-015).
 * Se anota antes de mandarlo. Sin `result` está pendiente; `unknown` (no se sabe) cuenta como que salió.
 */
export const orderPrints = sqliteTable(
  'order_prints',
  {
    id: text().primaryKey(),
    orderId: text().notNull().references(() => orders.id),
    branchId: text().notNull().references(() => branches.id),
    deviceId: text().notNull(),
    paper: text({ enum: ['ticket', 'kitchen'] }).notNull(),
    isReprint: integer({ mode: 'boolean' }).notNull(),
    /** El `kitchen_revision` del pedido cuando se armó el papel, no cuando salió. */
    revision: integer().notNull().default(0),
    /** Solo lleva lo que cambió («AGREGADO», «QUITADO» o «CAMBIO»): sirve si cocina tiene todo lo anterior. */
    isChange: integer({ mode: 'boolean' }).notNull().default(false),
    sentAt: text().notNull(),
    result: text({ enum: ['printed', 'unknown', 'failed', 'cancelled'] }),
    /** Cuándo se supo el resultado: con `printed`, la hora en que salió de la cola de Windows. */
    resolvedAt: text(),
  },
  (t) => [
    index('order_prints_order_idx').on(t.orderId),
    index('order_prints_pending_idx').on(t.sentAt).where(sql`result IS NULL`),
    check('order_prints_paper_ck', sql`paper IN ('ticket', 'kitchen')`),
    check('order_prints_result_ck', sql`result IS NULL OR result IN ('printed', 'unknown', 'failed', 'cancelled')`),
    check('order_prints_resolved_ck', sql`(result IS NULL) = (resolved_at IS NULL)`),
  ],
);
