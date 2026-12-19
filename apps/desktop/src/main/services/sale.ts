// La venta en la caja: el pedido en curso y guardarlo. Une OrderService con la impresora.
// El pedido en curso vive aquí, en memoria (ADR-004): si la ventana se cae o cambia el usuario, sigue. Si se cierra la
// app o se va la luz, se pierde (TRAMPAS).

import type { OrderDraftInput, PaperStatus, SavedOrder, SaleState } from '@pos/contracts';
import type { Order } from '@pos/core';
import type { Printer } from '../devices/printer';
import { PosError } from '../errors';
import type { Logger } from '../log';
import { savedOrderJob } from './order-job';
import type { OrderService } from './orders';

export interface SaleDeps {
  readonly orders: Pick<OrderService, 'create'>;
  readonly printer: Printer;
  readonly log: Pick<Logger, 'error'>;
}

export class SaleService {
  #draft: OrderDraftInput | null = null;
  #lastFolio: number | null = null;

  constructor(private readonly deps: SaleDeps) {}

  state(): SaleState {
    return { draft: this.#draft, lastFolio: this.#lastFolio };
  }

  keep(draft: OrderDraftInput): void {
    this.#draft = draft;
  }

  /** Guarda sin cobrar (mesa, comanda o encargo) y manda sus papeles sin esperarlos. */
  save(input: OrderDraftInput): SavedOrder {
    if (input.serviceType === 'dine_in' && !input.customerName?.trim()) {
      throw new PosError('VALIDACION', 'Escribe la mesa o el nombre.');
    }
    const { order, isNew, missingDepositCents } = this.deps.orders.create({ ...input, payments: [] });
    if (this.#draft?.id === order.id) this.#draft = null;
    this.#lastFolio = order.folio;
    return { folio: order.folio, papers: isNew ? this.#print(order) : 'none', missingDepositCents };
  }

  /** El pedido ya está guardado: aquí nada puede fallar hacia afuera. */
  #print(order: Order): PaperStatus {
    try {
      const job = savedOrderJob(order);
      if (!job) return 'none';
      if (!this.deps.printer.configured) return 'unconfigured';
      this.deps.printer.print(job).catch((err: unknown) => this.deps.log.error(`[venta] impresión del pedido ${order.folio}`, err));
      return 'queued';
    } catch (err) {
      this.deps.log.error(`[venta] no se pudo preparar la impresión del pedido ${order.folio}`, err);
      return 'failed';
    }
  }
}
