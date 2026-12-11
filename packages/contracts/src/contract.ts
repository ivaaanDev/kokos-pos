// Contrato IPC. Cada canal declara su entrada (validada con zod en main) y su salida (tipo de TS).
// Regla: la ventana manda intenciones e identificadores; los precios, permisos y totales
// siempre los decide main con la base de datos.

import { z } from 'zod';
import type { Channel, EventName } from './channels';

const channel = <Output>() => <Input extends z.ZodType>(input: Input) => ({ input, output: null as unknown as Output });

const Empty = z.undefined();

// ---------------------------------------------------------------- tipos de salida

export interface AppInfo {
  readonly version: string;
  readonly isPackaged: boolean;
  /** La ventana se recargó sola después de una caída. */
  readonly recoveredFromCrash: boolean;
}

// ---------------------------------------------------------------- canales

export const contract = {
  'app.info': channel<AppInfo>()(Empty),
  /** Diagnóstico: diálogo nativo para probar que el foco vuelve a la ventana. También en la app instalada. */
  'diag.nativeDialog': channel<{ response: number }>()(Empty),
  /** Diagnóstico: tira el proceso de la ventana. Solo en desarrollo. */
  'diag.crashRenderer': channel<null>()(Empty),
} satisfies Record<Channel, { input: z.ZodType; output: unknown }>;

export type Contract = typeof contract;
export type Input<C extends Channel> = z.input<Contract[C]['input']>;
export type Output<C extends Channel> = Contract[C]['output'];
/** Argumentos de invoke: ninguno si el canal no recibe entrada. */
export type InputArgs<C extends Channel> = Input<C> extends undefined ? [] : [input: Input<C>];

export interface EventPayloads {
  /** Teclas que main no deja pasar a Chromium ni al menú de Windows y reenvía a la ventana. */
  'shortcut': { key: 'F5' | 'F10' };
}

export type EventPayload<E extends EventName> = EventPayloads[E];

// ---------------------------------------------------------------- resultado

export type ErrorCode =
  | 'VALIDACION'
  | 'SIN_PERMISO'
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
