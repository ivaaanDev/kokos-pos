// Contrato IPC. Cada canal declara su entrada (validada con zod en main) y su salida (tipo de TS).
// Regla: la ventana manda intenciones e identificadores; los precios, permisos y totales
// siempre los decide main con la base de datos.

import { z } from 'zod';
import {
  CASH_REASON_MAX, DELIVERY_MODES, FOOD_EMOJI, ORDER_LIMITS, OUTFLOW_KINDS, PAYMENT_METHODS, ROLES, SERVICE_TYPES,
  type ByMethod, type CashCutView, type ClosedCutView, type DeliveryMode, type Order, type PaymentMethod, type PaymentStatus, type Role, type ServiceType,
} from '@pos/core';
import type { Channel, EventName } from './channels';

const channel = <Output>() => <Input extends z.ZodType>(input: Input) => ({ input, output: null as unknown as Output });

const Empty = z.undefined();
const Id = z.uuid();

/**
 * Contraseña nueva: de 8 a 64 caracteres, no solo espacios. No se recorta: se guarda tal cual se escribe.
 * 8 porque en la F4 cada usuario tendrá su espejo en Supabase Auth, que pide 8: así no hay contraseñas válidas solo en la caja.
 */
export const Password = z.string()
  .min(8, 'Mínimo 8 caracteres.')
  .max(64, 'Máximo 64 caracteres.')
  .refine((value) => value.trim() !== '', 'La contraseña no puede ser solo espacios.');
/** Para entrar: más permisiva, así el mensaje de error es el de main (contraseña incorrecta), no el del formato. */
export const LoginPassword = z.string().min(1, 'Escribe tu contraseña.').max(128, 'La contraseña es demasiado larga.');
export const UserName = z.string().trim().min(2, 'El nombre es de 2 a 40 letras.').max(40, 'El nombre es de 2 a 40 letras.');
export const BranchName = z.string().trim().min(2, 'El nombre de la sucursal es de 2 a 40 caracteres.').max(40, 'El nombre de la sucursal es de 2 a 40 caracteres.');
const RoleSchema = z.enum(ROLES);
/** Main revisa cada clave contra el catálogo de @pos/core y rechaza las que no se le pueden dar a un personal. */
export const PermissionList = z.array(z.string().max(64)).max(64);

/** Importe de catálogo en centavos: entero, de $0.00 a $99,999.99. La ventana lo convierte con `parsePesos`. */
export const Cents = z.number({ error: 'Escribe un importe.' })
  .int('El importe va en centavos enteros.')
  .min(0, 'El importe no puede ser negativo.')
  .max(9_999_999, 'El importe máximo es $99,999.99.');
/** Nombre de categoría, producto, grupo, modificador o zona. 60 para que quepan los nombres que traiga la G1. */
export const CatalogName = z.string().trim().min(2, 'El nombre es de 2 a 60 caracteres.').max(60, 'El nombre es de 2 a 60 caracteres.');
export const FreeSpecialties = z.number().int().min(0, 'De 0 a 10 especialidades gratis.').max(10, 'De 0 a 10 especialidades gratis.');
export const Emoji = z.enum(FOOD_EMOJI, { error: 'Elige un emoji de la lista.' });
export const ChargeMode = z.enum(DELIVERY_MODES);
/** Lo que se activa o desactiva desde el Menú. */
export const CATALOG_ENTITIES = ['category', 'product', 'group', 'modifier', 'zone'] as const;
export type CatalogEntity = (typeof CATALOG_ENTITIES)[number];

// ---------------------------------------------------------------- pedido

const text = (max: number, what: string) => z.string().trim().max(max, `${what}: máximo ${max} caracteres.`);
const DraftItem = z.strictObject({
  productId: Id,
  quantity: z.number().int().min(1, 'La cantidad es de 1 a 99.').max(ORDER_LIMITS.quantity, 'La cantidad es de 1 a 99.'),
  /** En el orden en que se eligieron: las primeras especialidades son las gratis. */
  modifierIds: z.array(Id).max(ORDER_LIMITS.modifiers, `Máximo ${ORDER_LIMITS.modifiers} opciones por producto.`),
  note: text(ORDER_LIMITS.itemNote, 'La nota para cocina').optional(),
});
const Items = z.array(DraftItem).max(ORDER_LIMITS.items, `Máximo ${ORDER_LIMITS.items} renglones por pedido.`);
/**
 * El pedido en curso, como lo arma la ventana: ids, cantidades y textos. Sin nombres, precios ni total, que salen del
 * catálogo. Un campo de más se rechaza: así ningún importe entra por aquí.
 */
export const OrderDraft = z.strictObject({
  /** Nace con el pedido y se conserva en los reintentos. */
  id: Id,
  serviceType: z.enum(SERVICE_TYPES),
  /** Cliente o «Mesa o nombre». */
  customerName: text(ORDER_LIMITS.customerName, 'El nombre').optional(),
  zoneId: Id.optional(),
  deliveryAddress: text(ORDER_LIMITS.deliveryAddress, 'La dirección').optional(),
  note: text(ORDER_LIMITS.note, 'La nota').optional(),
  /** Con fecha y hora de entrega, es un encargo. */
  scheduledFor: z.iso.datetime('La fecha de entrega no es válida.').optional(),
  items: Items,
});
export type OrderDraftInput = z.input<typeof OrderDraft>;
const SavableOrder = OrderDraft.extend({ items: Items.min(1, 'El pedido está vacío.') });

/** Lo que captura el cajero en un pago, en centavos: de $0.01 a $999,999.99. */
const PaidAmount = z.number({ error: 'Escribe un importe.' })
  .int('El importe va en centavos enteros.')
  .min(1, 'El pago debe ser mayor que $0.00.')
  .max(99_999_999, 'El importe máximo es $999,999.99.');
const PaymentCapture = z.strictObject({
  /** Nace al abrir el cobro y se conserva en los reintentos. */
  id: Id,
  method: z.enum(PAYMENT_METHODS),
  /** Lo que se abona al pedido, sin el cambio. */
  amountCents: PaidAmount,
  /** Con cuánto pagó, solo en efectivo. */
  receivedCents: PaidAmount.optional(),
});
export type PaymentCaptureInput = z.input<typeof PaymentCapture>;
const CapturedPayments = z.array(PaymentCapture).min(1, 'Agrega un pago.').max(ORDER_LIMITS.payments, `Máximo ${ORDER_LIMITS.payments} pagos por cobro.`);
/** El cobro de un pedido nuevo. Sin total ni cambio: los calcula main, y un campo de más se rechaza. */
export const ChargeRequest = z.strictObject({
  order: SavableOrder,
  payments: CapturedPayments,
  /** El cajero cobra el pedido completo: si los pagos no suman el total de main, CONFLICTO con el total nuevo. */
  paysInFull: z.boolean(),
  printTicket: z.boolean(),
});
export type ChargeInput = z.input<typeof ChargeRequest>;

/** El cobro del saldo de un pedido guardado. Con `paysInFull`, los pagos deben sumar lo que resta según main. */
export const CollectRequest = z.strictObject({
  id: Id,
  payments: CapturedPayments,
  paysInFull: z.boolean(),
  /** Solo en un encargo que queda pagado. */
  markDelivered: z.boolean(),
  printTicket: z.boolean(),
});
export type CollectInput = z.input<typeof CollectRequest>;

const RefundFields = {
  reason: z.string().trim().min(1, 'Escribe el motivo.').max(ORDER_LIMITS.cancelReason, `El motivo: máximo ${ORDER_LIMITS.cancelReason} caracteres.`),
  /** Uno por cada pago con algo por devolver. */
  refunds: z.array(z.strictObject({
    /** Nace al abrir «Cancelar» y se conserva en los reintentos. */
    id: Id,
    paymentId: Id,
    /** El método del pago, o efectivo. */
    method: z.enum(PAYMENT_METHODS),
  })).max(200),
};
/** Cómo se devuelve cada pago y por qué. Cuánto se devuelve lo calcula main. */
const RefundRequest = z.strictObject(RefundFields);
export type RefundInput = z.input<typeof RefundRequest>;
/** Cancelar un pedido. */
export const CancelRequest = z.strictObject({ id: Id, ...RefundFields });
export type CancelInput = z.input<typeof CancelRequest>;

/** Corregir cómo se registró un pago. */
export const CorrectMethodRequest = z.strictObject({
  /** El de la corrección: nace al abrir el diálogo y se conserva en los reintentos. */
  id: Id,
  paymentId: Id,
  /** El método que se vio al corregirlo. Si el pago ya tiene otro, CONFLICTO. */
  from: z.enum(PAYMENT_METHODS),
  method: z.enum(PAYMENT_METHODS),
  reason: z.string().trim().min(1, 'Escribe el motivo.').max(ORDER_LIMITS.cancelReason, `El motivo: máximo ${ORDER_LIMITS.cancelReason} caracteres.`),
});
export type CorrectMethodInput = z.input<typeof CorrectMethodRequest>;

/** Cada renglón lleva su id: con el de uno guardado conserva sus precios; con uno nuevo, entra con los de hoy. */
const EditItems = z.array(DraftItem.extend({ id: Id })).max(ORDER_LIMITS.items, `Máximo ${ORDER_LIMITS.items} renglones por pedido.`);
/** Un pedido guardado que se está editando. */
export const EditDraft = z.strictObject({
  /** El de `OrderDetail` al abrirlo. Si el pedido cambió desde entonces, CONFLICTO. */
  version: z.string().min(1).max(40),
  order: OrderDraft.extend({ items: EditItems }),
});
export type EditDraftInput = z.input<typeof EditDraft>;
/** Guardar la edición. Se cobra o se devuelve en el mismo paso, nunca las dos cosas. */
export const UpdateRequest = z.strictObject({
  version: EditDraft.shape.version,
  order: OrderDraft.extend({ items: EditItems.min(1, 'El pedido no puede quedar vacío. Para quitar todo, cancélalo.') }),
  payment: CollectRequest.omit({ id: true }).nullable(),
  /** Obligatorio si el total nuevo queda por debajo de lo pagado. */
  refund: RefundRequest.nullable(),
});
export type UpdateInput = z.input<typeof UpdateRequest>;

// ---------------------------------------------------------------- caja

/** Abrir la caja. El fondo puede ser $0.00. */
export const OpenCashRequest = z.strictObject({
  /** Nace al preguntar el fondo y se conserva en los reintentos. Igual en entradas y salidas. */
  id: Id,
  openingCents: Cents,
});
export type OpenCashInput = z.input<typeof OpenCashRequest>;

/** Efectivo que entra sin ser una venta. */
export const MoveInRequest = z.strictObject({
  id: Id,
  amountCents: Cents.min(1, 'El monto debe ser mayor que $0.00.'),
  reason: z.string().trim().min(1, 'Escribe el motivo.').max(CASH_REASON_MAX, `El motivo: máximo ${CASH_REASON_MAX} caracteres.`),
});
export type MoveInInput = z.input<typeof MoveInRequest>;

/** Efectivo que sale sin ser un reembolso. */
export const MoveOutRequest = MoveInRequest.extend({ kind: z.enum(OUTFLOW_KINDS, { error: 'Elige si es gasto, sueldo o retiro.' }) });
export type MoveOutInput = z.input<typeof MoveOutRequest>;

/** Cerrar el corte: qué caja se contó y cuánto había. Lo esperado y la diferencia los calcula main. */
export const CloseCashRequest = z.strictObject({ id: Id, countedCents: Cents });
export type CloseCashInput = z.input<typeof CloseCashRequest>;

// ---------------------------------------------------------------- tipos de salida

export interface AppInfo {
  readonly version: string;
  readonly isPackaged: boolean;
  /** La ventana se recargó sola después de una caída. */
  readonly recoveredFromCrash: boolean;
}

export interface BranchSummary {
  readonly id: string;
  readonly name: string;
}

export interface SetupStatus {
  /** La sucursal de esta caja. Mientras sea null, main solo atiende `app.info`, `setup.status` y `setup.createBranch`. */
  readonly branch: BranchSummary | null;
  /** No hay ningún usuario: la caja pide crear el primer admin. */
  readonly needsFirstAdmin: boolean;
}

export interface OperatorSummary {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
}

export interface CurrentOperator extends OperatorSummary {
  /** Permisos marcados (solo personal; el admin los tiene todos y aquí va vacío). */
  readonly permissions: readonly string[];
  /** Mientras sea true, main solo atiende `auth.changePassword` y `auth.logout`. */
  readonly mustChangePassword: boolean;
}

/** Lo que la pantalla de usuarios ve de cada usuario. Nunca incluye el hash ni la contraseña. */
export interface UserSummary extends OperatorSummary {
  readonly permissions: readonly string[];
  readonly active: boolean;
  readonly mustChangePassword: boolean;
  /** ISO en UTC si el usuario está bloqueado ahora mismo en esta caja; si no, null. */
  readonly lockedUntil: string | null;
}

export interface PrinterSummary {
  /** El nombre con el que Windows la conoce: es el que se manda a `printer.select`. */
  readonly name: string;
  readonly description: string;
}

/** `printed` significa que salió de la cola de Windows: no asegura que el papel haya salido. */
export type PrintResult = 'printed' | 'stuck' | 'failed' | 'cancelled' | 'unconfigured';

export interface PrintOutcome {
  readonly result: PrintResult;
  readonly message: string;
}

/** `checking`: todavía no se le pregunta a Windows. `ready`: prendida y conectada; no se sabe si tiene papel (ADR-015). */
export type PrinterState = 'unconfigured' | 'checking' | 'ready' | 'disconnected';

/** `stuck`: hay algo pendiente y se puede cancelar. `failed`: algo ya no va a salir solo; se cierra a mano. */
export interface PrinterNotice {
  readonly kind: 'stuck' | 'failed';
  readonly title: string;
  readonly detail: string;
}

export interface PrinterStatus {
  /** La impresora elegida en esta caja. */
  readonly printer: string | null;
  readonly state: PrinterState;
  /** El motivo, si Windows lo dice: «Apagada o desconectada». */
  readonly detail: string | null;
  readonly notices: readonly PrinterNotice[];
}

/** `corte`: al cerrar el corte (E3). */
export type BackupReason = 'manual' | 'auto' | 'corte';

export interface BackupStatus {
  /** Último respaldo hecho, o null si nunca hubo. */
  readonly last: { readonly createdAt: string; readonly bytes: number; readonly reason: BackupReason } | null;
  /** Donde caería un respaldo ahora: la carpeta elegida si está disponible; si no, la de por omisión. */
  readonly folder: string;
  /** La carpeta elegida, aunque no esté disponible. null: se usa la de por omisión. */
  readonly customFolder: string | null;
  /** Lo que hay que saber ahora (la carpeta elegida no está, el último intento falló), o null. */
  readonly warning: string | null;
}

export interface CategoryView {
  readonly id: string;
  readonly name: string;
  readonly emoji: string;
  readonly active: boolean;
}

export interface ProductView {
  readonly id: string;
  readonly categoryId: string;
  readonly name: string;
  readonly priceCents: number;
  readonly chargesDelivery: boolean;
  readonly freeSpecialties: number;
  readonly extraSpecialtyPriceCents: number;
  readonly active: boolean;
}

export interface ModifierGroupView {
  readonly id: string;
  readonly categoryId: string;
  readonly name: string;
  readonly isSpecialty: boolean;
  readonly active: boolean;
}

export interface ModifierView {
  readonly id: string;
  readonly groupId: string;
  readonly name: string;
  /** Siempre 0 en un grupo de especialidades: se cobra el precio extra del producto. */
  readonly priceCents: number;
  readonly active: boolean;
}

export interface DeliveryZoneView {
  readonly id: string;
  readonly name: string;
  readonly costCents: number;
  readonly chargeMode: DeliveryMode;
  readonly active: boolean;
}

/** Todo el catálogo, con los desactivados, ordenado por nombre. Las zonas son solo las de la sucursal de esta caja. */
export interface Catalog {
  readonly categories: readonly CategoryView[];
  readonly products: readonly ProductView[];
  readonly groups: readonly ModifierGroupView[];
  readonly modifiers: readonly ModifierView[];
  readonly zones: readonly DeliveryZoneView[];
}

/** Qué pasó con los papeles al guardar. `queued` no dice que salieron: eso llega por `printer.changed`. */
export type PaperStatus = 'queued' | 'none' | 'unconfigured' | 'failed';

export interface SavedOrder {
  readonly folio: number;
  /** Los encargos no sacan nada al guardarse: `none`. */
  readonly papers: PaperStatus;
  /** Un encargo con menos del anticipo mínimo: cuánto era. Si no, null. */
  readonly missingDepositCents: number | null;
}

export interface ChargedOrder extends SavedOrder {
  /** Lo que falta por cobrar. 0 si se pagó completo. */
  readonly balanceCents: number;
  /** El cambio de todos los pagos en efectivo de este cobro. null si no hubo efectivo. */
  readonly changeCents: number | null;
}

/**
 * La orden de cocina de un pedido: `pending` espera su turno o está atorada; `out` ya salió, o no se sabe; `outdated`, salió pero
 * le falta un cambio; `never`, no ha salido.
 */
export type KitchenState = 'pending' | 'out' | 'outdated' | 'never';

/** Un pedido abierto, para la lista de Comandas. Los importes los calcula main. */
export interface OrderSummary {
  readonly id: string;
  readonly folio: number;
  /** Día en que se tomó. El folio se repite cada día. */
  readonly businessDate: string;
  readonly createdAt: string;
  readonly customerName: string;
  readonly serviceType: ServiceType;
  /** Solo en domicilio. */
  readonly zoneName: string | null;
  readonly scheduledFor: string | null;
  readonly totalCents: number;
  readonly balanceCents: number;
  readonly paymentStatus: PaymentStatus;
  readonly kitchen: KitchenState;
}

export interface OrderDetail {
  /** Cambia con cada cambio del pedido. Viaja de regreso al editarlo. */
  readonly version: string;
  readonly order: Order;
  readonly totalCents: number;
  readonly paidCents: number;
  readonly balanceCents: number;
  readonly paymentStatus: PaymentStatus;
  readonly kitchen: KitchenState;
  /** Nombre de quien tomó la orden y de quien cobró, por su id. */
  readonly operators: Readonly<Record<string, string>>;
}

/** Un pedido en Ventas: abierto, cerrado o cancelado. */
export interface HistoryEntry extends Omit<OrderSummary, 'kitchen'> {
  readonly deliveredAt: string | null;
  readonly cancelledAt: string | null;
}

/** Un día de la pizzería. Los importes son de los pagos y reembolsos registrados ese día, no de los pedidos tomados ese día. */
export interface HistoryDay {
  /** «2026-12-19». */
  readonly date: string;
  /** Los tomados ese día y los de otro que tuvieron un pago o un reembolso ese día. Del más nuevo al más viejo. */
  readonly orders: readonly HistoryEntry[];
  readonly collected: ByMethod;
  /** Sin signo. */
  readonly refunded: ByMethod;
  readonly netCents: number;
  /** Cuántos pagos de ese día no están como en el papel de su corte, porque se corrigieron después. */
  readonly correctedAfterCut: number;
}

export interface HistorySearch {
  readonly orders: readonly HistoryEntry[];
  /** Hay más de los que caben: se mandan los más nuevos. */
  readonly hasMore: boolean;
}

/** Un papel que se mandó a la impresora. */
export interface OrderPrint {
  readonly id: string;
  readonly paper: 'ticket' | 'kitchen';
  readonly isReprint: boolean;
  /** Solo lleva lo que cambió al editar. */
  readonly isChange: boolean;
  readonly sentAt: string;
  /** null: sigue en espera. `printed`: salió de la cola de Windows. */
  readonly result: 'printed' | 'unknown' | 'failed' | 'cancelled' | null;
}

/** Una vez que se corrigió el método de un pago. */
export interface PaymentCorrection {
  readonly id: string;
  readonly paymentId: string;
  readonly from: PaymentMethod;
  readonly to: PaymentMethod;
  readonly reason: string;
  readonly operatorName: string;
  readonly createdAt: string;
}

/** La caja en que entró un pago. */
export interface PaymentCash {
  readonly openedAt: string;
  /** null: sigue abierta. */
  readonly closedAt: string | null;
  /** El método con que quedó en la foto de ese corte. null: sigue abierta. */
  readonly cutMethod: PaymentMethod | null;
}

export interface HistoryOrder extends OrderDetail {
  /** Del más viejo al más nuevo. */
  readonly prints: readonly OrderPrint[];
  /** La caja en que entró cada pago o reembolso, por su id. null: es de antes de que hubiera cajas. */
  readonly cash: Readonly<Record<string, PaymentCash | null>>;
  /** De todos sus pagos, de la más vieja a la más nueva. */
  readonly corrections: readonly PaymentCorrection[];
}

export interface CollectedOrder {
  readonly folio: number;
  readonly papers: PaperStatus;
  readonly balanceCents: number;
  /** Como en `ChargedOrder`. */
  readonly changeCents: number | null;
  readonly isDelivered: boolean;
}

export interface UpdatedOrder {
  readonly folio: number;
  readonly papers: PaperStatus;
  /** Qué se mandó a cocina: solo el cambio, la orden completa o nada. `papers` dice si se pudo. */
  readonly kitchen: 'change' | 'full' | 'none';
  /** Al editarlo quedó como encargo con menos del anticipo mínimo: cuánto era. Si no, null. */
  readonly missingDepositCents: number | null;
  readonly balanceCents: number;
  /** Como en `ChargedOrder`. */
  readonly changeCents: number | null;
  readonly isDelivered: boolean;
  /** Lo que hay que sacar del cajón. */
  readonly cashCents: number;
}

export interface CancelledOrder {
  readonly folio: number;
  /** `none`: no había nada que imprimir ni cajón que abrir, o es un reintento. */
  readonly papers: PaperStatus;
  readonly refunds: ReadonlyArray<{ readonly method: PaymentMethod; readonly amountCents: number }>;
  /** Lo que hay que sacar del cajón. */
  readonly cashCents: number;
}

/** La caja abierta. Sin importes: la ve cualquiera con sesión. */
export interface CashSessionSummary {
  readonly id: string;
  readonly openedAt: string;
  readonly openedByName: string;
  /** Ya se empezó a contar para cerrarla: el cajón no se vuelve a abrir. */
  readonly isCounting: boolean;
}

export interface CashDone {
  /** El cajón. `none`: no se movió efectivo (fondo de $0.00), o es un reintento. */
  readonly drawer: PaperStatus;
}

export interface ClosedCash {
  readonly countedCents: number;
  /** Contado menos esperado. null sin `caja.verEsperado`. */
  readonly differenceCents: number | null;
  /** El papel del corte. `none`: es un reintento. */
  readonly papers: PaperStatus;
}

/** Un renglón de «Cortes anteriores». */
export interface ClosedCashSummary {
  readonly id: string;
  readonly openedAt: string;
  readonly closedAt: string;
  readonly closedByName: string;
  readonly expectedCents: number;
  readonly countedCents: number;
  readonly differenceCents: number;
}

/** Desde cuánto se acepta el anticipo de un encargo sin avisar. */
export interface MinDeposit {
  readonly cents: number;
}

export interface SaleState {
  /** El pedido en curso, o null si no hay. */
  readonly draft: OrderDraftInput | null;
  /** El folio del último pedido guardado desde que se abrió la app. */
  readonly lastFolio: number | null;
  /** El pedido guardado que se estaba editando, si hay. */
  readonly edit?: EditDraftInput;
}

export interface ProductSaveResult {
  readonly product: ProductView;
  /** Avisos que no impiden guardar (precio 0). */
  readonly warnings: readonly string[];
}

// ---------------------------------------------------------------- canales

export const contract = {
  'app.info': channel<AppInfo>()(Empty),

  'setup.status': channel<SetupStatus>()(Empty),
  /** Solo si la caja no tiene sucursal: la crea y la deja como la suya. */
  'setup.createBranch': channel<SetupStatus>()(z.object({ name: BranchName })),
  /** Solo con la base sin usuarios: crea el primer admin. */
  'setup.createFirstAdmin': channel<SetupStatus>()(z.object({ name: UserName, password: Password })),

  /** Usuarios activos, para elegir quién entra. Sin permisos ni estado. */
  'auth.operators': channel<OperatorSummary[]>()(Empty),
  'auth.login': channel<CurrentOperator>()(z.object({ operatorId: Id, password: LoginPassword })),
  'auth.current': channel<CurrentOperator | null>()(Empty),
  'auth.logout': channel<null>()(Empty),
  'auth.changePassword': channel<CurrentOperator>()(z.object({ current: LoginPassword, next: Password })),

  'users.list': channel<UserSummary[]>()(Empty),
  /** Un personal nuevo sin `permissions` recibe los de omisión del catálogo. */
  'users.create': channel<UserSummary>()(z.object({
    name: UserName,
    role: RoleSchema,
    password: Password,
    permissions: PermissionList.optional(),
  })),
  'users.update': channel<UserSummary>()(z.object({
    id: Id,
    name: UserName.optional(),
    role: RoleSchema.optional(),
    permissions: PermissionList.optional(),
  })),
  /** Contraseña temporal: a otro usuario lo obliga a cambiarla al entrar. */
  'users.setPassword': channel<UserSummary>()(z.object({ id: Id, password: Password })),
  'users.setActive': channel<UserSummary>()(z.object({ id: Id, active: z.boolean() })),
  'users.unlock': channel<UserSummary>()(z.object({ id: Id })),

  /** Con sesión: lo usa el Menú y, desde la E, la venta. */
  'catalog.get': channel<Catalog>()(Empty),
  // Sin `id` crea; con `id` edita. Piden `catalogo.editar`. Aquí la ventana sí manda importes: es el precio de catálogo,
  // y main lo valida. Los importes de una venta nunca vienen de la ventana.
  'catalog.saveCategory': channel<CategoryView>()(z.object({ id: Id.optional(), name: CatalogName, emoji: Emoji })),
  /** Si la categoría no tiene grupo de especialidades, main guarda 0 gratis y 0 de extra. */
  'catalog.saveProduct': channel<ProductSaveResult>()(z.object({
    id: Id.optional(),
    categoryId: Id,
    name: CatalogName,
    priceCents: Cents,
    chargesDelivery: z.boolean(),
    freeSpecialties: FreeSpecialties,
    extraSpecialtyPriceCents: Cents,
  })),
  /** Al editar, la categoría y la bandera no cambian: si llegan distintas, main responde VALIDACION. */
  'catalog.saveGroup': channel<ModifierGroupView>()(z.object({ id: Id.optional(), categoryId: Id, name: CatalogName, isSpecialty: z.boolean() })),
  /** Al editar, el grupo no cambia. En un grupo de especialidades no lleva precio (se guarda 0); en los demás es obligatorio. */
  'catalog.saveModifier': channel<ModifierView>()(z.object({ id: Id.optional(), groupId: Id, name: CatalogName, priceCents: Cents.optional() })),
  /** La sucursal la pone main: siempre la de esta caja. */
  'catalog.saveZone': channel<DeliveryZoneView>()(z.object({ id: Id.optional(), name: CatalogName, costCents: Cents, chargeMode: ChargeMode })),
  'catalog.setActive': channel<null>()(z.object({ entity: z.enum(CATALOG_ENTITIES), id: Id, active: z.boolean() })),

  /**
   * Guarda un pedido sin cobrar: mesa, comanda o encargo. Pide `comanda.crear`. Repetir la misma petición devuelve el
   * mismo folio sin imprimir otra vez; el mismo `id` con otro contenido es CONFLICTO.
   */
  'orders.save': channel<SavedOrder>()(SavableOrder),
  /** Guarda y cobra un pedido nuevo, todo o nada. Pide `venta.cobrar` y, como todo cobro o reembolso, la caja abierta. Los reintentos, como en `orders.save`. */
  'orders.charge': channel<ChargedOrder>()(ChargeRequest),
  /** Los pedidos abiertos: con saldo, o encargos sin entregar. Con sesión. */
  'orders.list': channel<OrderSummary[]>()(Empty),
  'orders.get': channel<OrderDetail>()(z.object({ id: Id })),
  /** Cobra el saldo de un pedido guardado, todo o nada. Pide `venta.cobrar`. Repetir los mismos pagos no cobra ni imprime otra vez. */
  'orders.collect': channel<CollectedOrder>()(CollectRequest),
  /**
   * Guarda la edición de un pedido abierto y manda a cocina lo que cambió. Pide `comanda.crear`; con cobro, también
   * `venta.cobrar`, y si hay que devolver, el mismo permiso que cancelar. Repetir la misma petición responde lo guardado.
   */
  'orders.update': channel<UpdatedOrder>()(UpdateRequest),
  /** Marca un encargo pagado como entregado, o lo deshace. Pide `comanda.crear`. Repetirlo no cambia nada. */
  'orders.setDelivered': channel<null>()(z.object({ id: Id, delivered: z.boolean() })),
  /**
   * Cancela y devuelve lo pagado, todo o nada. Pide `venta.cancelar` si estaba pagado completo; si no, `comanda.cancelar`.
   * Repetir la misma petición responde lo guardado, sin otro reembolso, papel ni cajón; con otra, CONFLICTO.
   */
  'orders.cancel': channel<CancelledOrder>()(CancelRequest),
  /**
   * Corrige el método de un pago, aunque su corte ya se haya cerrado: la foto no cambia. No mueve dinero ni abre el cajón. Pide
   * `venta.metodoPago`. Repetir la misma petición no cambia nada; con otra, CONFLICTO.
   */
  'orders.correctMethod': channel<null>()(CorrectMethodRequest),
  /** «Imprimir cuenta»: no cobra ni abre el cajón. Pide `comanda.crear`. */
  'orders.printBill': channel<null>()(z.object({ id: Id })),
  /** La orden de cocina que nunca salió. Pide `comanda.crear`. Si ya salió, o está en espera o atorada, CONFLICTO. */
  'orders.sendKitchen': channel<null>()(z.object({ id: Id })),
  /** La que ya salió, completa y con «REIMPRESIÓN». Pide `venta.reimprimir`. Si nunca salió, o está en espera o atorada, CONFLICTO. */
  'orders.reprintKitchen': channel<null>()(z.object({ id: Id })),
  /** El ticket del cliente con «REIMPRESIÓN», sin cocina ni cajón. Pide `venta.reimprimir`. También el de un pedido cancelado. */
  'orders.reprintTicket': channel<null>()(z.object({ id: Id })),

  // Ventas: todo pide `venta.verDelDia`. Solo lee.
  'history.day': channel<HistoryDay>()(z.strictObject({ date: z.iso.date('Esa fecha no es válida.') })),
  /** Por nombre o por folio, en todos los días. */
  'history.search': channel<HistorySearch>()(z.strictObject({ text: z.string().trim().min(1, 'Escribe un nombre o un número de pedido.').max(ORDER_LIMITS.customerName) })),
  'history.order': channel<HistoryOrder>()(z.strictObject({ id: Id })),

  /** El pedido en curso vive en main (ADR-004): si la ventana se cae o cambia el usuario, sigue. */
  'sale.get': channel<SaleState>()(Empty),
  'sale.keep': channel<null>()(OrderDraft),
  /** La edición a medias, aparte del pedido en curso. null: se terminó o se descartó. */
  'sale.keepEdit': channel<null>()(EditDraft.nullable()),
  'sale.minDeposit': channel<MinDeposit>()(Empty),
  /** Pide `config.admin`. Con $0.00 no hay mínimo. */
  'sale.setMinDeposit': channel<MinDeposit>()(z.object({ cents: Cents })),

  /** La caja abierta, o null si está cerrada. Con sesión. */
  'cash.status': channel<CashSessionSummary | null>()(Empty),
  /** Sus cuentas al momento, o null si está cerrada. Con sesión; sin `caja.verEsperado`, main quita todos los importes. */
  'cash.cut': channel<CashCutView | null>()(Empty),
  /** Pide `caja.abrir`. Con fondo mayor que $0.00 abre el cajón. Los reintentos, como en `orders.save`. */
  'cash.open': channel<CashDone>()(OpenCashRequest),
  /** Piden `caja.entrada` y `caja.salida`. Abren el cajón. Sin caja abierta, o sin tanto efectivo en ella, CONFLICTO. */
  'cash.moveIn': channel<CashDone>()(MoveInRequest),
  'cash.moveOut': channel<CashDone>()(MoveOutRequest),
  /** Pide `caja.corte`. Empezar a contar abre el cajón una sola vez por caja abierta. */
  'cash.count': channel<CashDone>()(z.strictObject({ id: Id })),
  /** Pide `caja.corte`. Guarda la foto, imprime y respalda. Repetirlo con lo mismo contado responde lo guardado; con otro, CONFLICTO. */
  'cash.close': channel<ClosedCash>()(CloseCashRequest),
  /** Piden `caja.verEsperado`. Los últimos cortes, del más nuevo al más viejo, leídos de su foto. */
  'cash.history': channel<ClosedCashSummary[]>()(Empty),
  'cash.historyDetail': channel<ClosedCutView>()(z.strictObject({ id: Id })),
  'cash.reprint': channel<{ readonly papers: PaperStatus }>()(z.strictObject({ id: Id })),

  /** Con sesión: cualquiera ve el estado de la impresora y puede cancelar lo que no salió. */
  'printer.status': channel<PrinterStatus>()(Empty),
  /** Borra de la cola de Windows lo atorado y descarta lo que espera. No toca trabajos de otros programas. */
  'printer.cancelPending': channel<PrinterStatus>()(Empty),
  'printer.dismissNotice': channel<PrinterStatus>()(Empty),
  /** Impresoras instaladas en esta PC. */
  'printer.list': channel<PrinterSummary[]>()(Empty),
  /** La impresora de esta caja. main revisa que esté instalada. */
  'printer.select': channel<PrinterStatus>()(z.object({ printer: z.string().min(1).max(260) })),

  // Respaldos: todo pide `config.admin`.
  'backup.status': channel<BackupStatus>()(Empty),
  'backup.now': channel<BackupStatus>()(Empty),
  /** La carpeta la elige la persona en un diálogo nativo de main: la ventana nunca manda una ruta. Si cancela, nada cambia. */
  'backup.pickFolder': channel<BackupStatus>()(Empty),
  'backup.useDefaultFolder': channel<BackupStatus>()(Empty),

  /** Diagnóstico: diálogo nativo para probar que el foco vuelve a la ventana. También en la app instalada. */
  'diag.nativeDialog': channel<{ response: number }>()(Empty),
  /** Diagnóstico: tira el proceso de la ventana. Solo en desarrollo. */
  'diag.crashRenderer': channel<null>()(Empty),
  /** Diagnóstico: imprime un pedido inventado, sin guardarlo. Responde cuando le toca su turno y termina. */
  'diag.printSample': channel<PrintOutcome>()(Empty),
  /** Diagnóstico: lo que Windows dice de la impresora, sin traducir. */
  'diag.printerFlags': channel<{ text: string }>()(Empty),
} satisfies Record<Channel, { input: z.ZodType; output: unknown }>;

export type Contract = typeof contract;
export type Input<C extends Channel> = z.input<Contract[C]['input']>;
export type Output<C extends Channel> = Contract[C]['output'];
/** Argumentos de invoke: ninguno si el canal no recibe entrada. */
export type InputArgs<C extends Channel> = Input<C> extends undefined ? [] : [input: Input<C>];

export interface EventPayloads {
  /** Teclas que main no deja pasar a Chromium ni al menú de Windows y reenvía a la ventana. */
  'shortcut': { key: 'F5' | 'F10' };
  /** Entró, salió o cambió el usuario con sesión (permisos, rol, contraseña pendiente o baja). */
  'session.changed': CurrentOperator | null;
  /** Cambió el estado de la impresora o sus avisos. */
  'printer.changed': PrinterStatus;
  /** Cambió un pedido, o se supo si salió su orden de cocina. Sin datos: quien lo necesite los pide. */
  'orders.changed': null;
  /** Se abrió la caja, o entró o salió efectivo sin una venta. Sin datos, porque llega a cualquier sesión. */
  'cash.changed': null;
  /** Cambió el último respaldo o su carpeta. Trae rutas: main solo lo manda si la sesión tiene `config.admin`. */
  'backup.changed': BackupStatus;
}

export type EventPayload<E extends EventName> = EventPayloads[E];

// ---------------------------------------------------------------- resultado

export type ErrorCode =
  | 'VALIDACION'
  | 'SIN_SESION'
  | 'DEBE_CAMBIAR_CONTRASENA'
  | 'SIN_PERMISO'
  | 'CREDENCIALES'
  | 'BLOQUEADO'
  | 'NO_ENCONTRADO'
  | 'CONFLICTO'
  | 'INTERNO';

/** Electron serializa mal las excepciones entre procesos: main siempre responde con este sobre. */
export type IpcResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: { readonly code: ErrorCode; readonly message: string } };

/** Lo que el preload expone en window.pos. Nada más. */
export interface PosBridge {
  invoke<C extends Channel>(channel: C, ...args: InputArgs<C>): Promise<IpcResult<Output<C>>>;
  on<E extends EventName>(event: E, listener: (payload: EventPayload<E>) => void): () => void;
}
