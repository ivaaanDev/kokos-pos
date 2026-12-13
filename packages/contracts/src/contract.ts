// Contrato IPC. Cada canal declara su entrada (validada con zod en main) y su salida (tipo de TS).
// Regla: la ventana manda intenciones e identificadores; los precios, permisos y totales
// siempre los decide main con la base de datos.

import { z } from 'zod';
import { ROLES, type Role } from '@pos/core';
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
/** Prueba de impresión (C1). `driver`: HTML por el driver de Windows. `raw`: bytes ESC/POS directos a la cola. */
export const PRINT_METHODS = ['driver', 'raw'] as const;
export type PrintMethod = (typeof PRINT_METHODS)[number];
/** Main revisa cada clave contra el catálogo de @pos/core y rechaza las que no se le pueden dar a un personal. */
export const PermissionList = z.array(z.string().max(64)).max(64);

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
  /** El nombre con el que Windows la conoce: es el que se manda a `diag.printTest`. */
  readonly name: string;
  readonly description: string;
}

export interface PrintTestResult {
  /** Windows aceptó el trabajo. No asegura que el papel haya salido. */
  readonly ok: boolean;
  /** Lo que tardó el envío. */
  readonly ms: number;
  readonly message: string;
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

  /** Diagnóstico: diálogo nativo para probar que el foco vuelve a la ventana. También en la app instalada. */
  'diag.nativeDialog': channel<{ response: number }>()(Empty),
  /** Diagnóstico: tira el proceso de la ventana. Solo en desarrollo. */
  'diag.crashRenderer': channel<null>()(Empty),
  /** Diagnóstico: impresoras instaladas en esta PC. */
  'diag.printers': channel<PrinterSummary[]>()(Empty),
  /** Diagnóstico: manda el ticket de prueba (lo arma main). Si falla, main ya lo avisó con un diálogo. */
  'diag.printTest': channel<PrintTestResult>()(z.object({ method: z.enum(PRINT_METHODS), printer: z.string().min(1).max(260) })),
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
