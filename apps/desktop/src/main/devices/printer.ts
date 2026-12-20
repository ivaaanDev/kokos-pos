// La impresora de tickets vista por los servicios (venta, comandas, corte), y lo que ella necesita de la cola de Windows.
// La forma sale de Mostrador (devices/printer.ts). La implementación real es `PrintingService` (services/printing.ts),
// que manda los bytes por un `PrintDriver`: el de Windows (raw-print.ts) o el simulado (fake-printer.ts).

import type { KitchenState, PrintOutcome } from '@pos/contracts';
import type { TicketLine } from './escpos';

/** Lo que sale en UN envío a la impresora (ADR-014). Sin ningún papel y con `drawer`, solo abre el cajón. */
export interface PrintJob {
  /** Cómo se le dice a quien está en la caja: «Pedido 27». Sin datos del cliente: va al log. */
  readonly label: string;
  readonly ticket: readonly TicketLine[] | null;
  readonly kitchen: readonly TicketLine[] | null;
  readonly drawer: boolean;
  /** De qué pedido son los papeles, para anotar si salieron. null: no se anota (el de ejemplo y la cuenta). */
  readonly order: {
    readonly id: string;
    readonly isReprint: boolean;
    /** Qué versión del pedido lleva la orden de cocina. Sin ella, 0. */
    readonly revision?: number | undefined;
    /** La orden de cocina solo trae lo que cambió. */
    readonly isChange?: boolean;
  } | null;
}

export type { KitchenState };

export interface Printer {
  /** ¿Hay una impresora elegida en esta caja? */
  readonly configured: boolean;
  /**
   * Nunca lanza: un fallo al imprimir no deshace una venta. Quien guarda la venta no espera esta promesa: si un trabajo
   * anterior está atorado, este espera su turno. El aviso llega por el evento `printer.changed`.
   */
  print(job: PrintJob): Promise<PrintOutcome>;
  kitchenState(orderId: string): KitchenState;
}

/** Lo que Windows dice de la impresora y de los trabajos de la caja en su cola. Las banderas van sin traducir. */
export interface QueueReading {
  /** Trabajos de la caja que siguen en la cola. Al cancelar, los que había. */
  readonly jobs: number;
  /** JOB_STATUS_* de esos trabajos (o lo último que se vio antes de que salieran). */
  readonly jobStatus: number;
  /** PRINTER_STATUS_*; null si no se pudo leer. */
  readonly printerStatus: number | null;
  /** PRINTER_ATTRIBUTE_*; null si no se pudo leer. */
  readonly attributes: number | null;
  /** Lo que el trabajo estuvo en la cola, o lo que tardó en borrarse. */
  readonly ms: number;
}

export interface SendResult {
  /** `printed`: salió de la cola de Windows. No asegura que el papel haya salido. */
  readonly result: 'printed' | 'stuck' | 'cancelled';
  readonly reading: QueueReading | null;
}

/** Las tres cosas que se le piden a la cola de Windows. Cualquiera lanza `PrintError` si no se pudo. */
export interface PrintDriver {
  /** Manda un trabajo y lo vigila unos segundos. Si lanza, no quedó en la cola (salvo `uncertain`). `label` solo lo usa la simulada. */
  send(printer: string, bytes: Buffer, label?: string): Promise<SendResult>;
  status(printer: string): Promise<QueueReading>;
  /** Borra de la cola todos los trabajos de la caja, y solo esos. `gone`: ya no queda ninguno. */
  cancel(printer: string): Promise<{ readonly found: number; readonly gone: boolean }>;
}
