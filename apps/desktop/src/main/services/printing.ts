// La impresora de esta caja (ADR-014 y ADR-015). Reglas:
//   - Un trabajo a la vez. Uno atorado detiene a los que siguen, que esperan AQUÍ y no en la cola de Windows.
//   - Nunca se reenvía nada solo: repetir un envío duplica papeles y abre el cajón otra vez.
//   - `print` nunca lanza: un fallo al imprimir no deshace una venta. El aviso va por `printer.changed`.
//   - Lo que espera vive en memoria: si la app se cierra, se pierde. El pedido sigue en la base y se reimprime.
//   - Cada papel de un pedido se anota al mandarlo (prints.ts). Si la app se cierra antes de saber si salió, se resuelve al
//     arrancar: sigue en la cola, o ya no está y cuenta como que salió.

import type { PrinterNotice, PrinterState, PrinterStatus, PrinterSummary, PrintOutcome } from '@pos/contracts';
import type { Db } from '../db';
import { describeJob, jobBytes } from '../devices/print-job';
import { PrintError } from '../devices/print-error';
import type { KitchenState, PrintDriver, Printer, PrintJob, QueueReading } from '../devices/printer';
import { formatReading, printerProblem } from '../devices/printer-status';
import { PosError } from '../errors';
import type { Logger } from '../log';
import { writeAudit, type Audit } from './audit';
import { newOrderJob, sampleOrder } from './order-job';
import { kitchenStateOf, pendingPrints, recordSend, resolvePrints, type PrintResolution } from './prints';
import { getSetting, setSetting } from './settings';

/** Cada revisión abre un PowerShell: en reposo, pocas. */
export const IDLE_CHECK_MS = 60_000;
/** Con algo atorado se revisa seguido, para quitar el aviso en cuanto salga. */
export const STUCK_CHECK_MS = 5_000;
/**
 * Un trabajo que esperó más que esto ya no abre el cajón: quien cobró ya no está enfrente. Es más que la vigilancia del
 * trabajo anterior (`WATCH_MS`, 12 s) para que uno lento, pero que sí salió, no deje cerrado el cajón del que sigue.
 */
export const DRAWER_MAX_WAIT_MS = 14_000;
const MAX_FAILURES = 20;

const UNEXPECTED = 'Ocurrió un error inesperado. Quedó registrado en el log.';
const UNKNOWN = 'No se sabe si salió; revisa el papel';

export interface PrintingDeps {
  readonly db: Db;
  readonly session: { current(): { readonly id: string } | null };
  readonly audit: Audit;
  readonly log: Pick<Logger, 'info' | 'warn' | 'error'>;
  readonly emit: (status: PrinterStatus) => void;
  /** Cambió lo que se sabe de los papeles de un pedido. `emit` no lo dice: si todo sale bien, el estado es el mismo. */
  readonly onOrdersChanged?: () => void;
  readonly driver: PrintDriver;
  readonly listPrinters: () => Promise<PrinterSummary[]>;
  readonly now?: () => number;
}

interface Entry {
  readonly job: PrintJob;
  readonly requestedAt: number;
  readonly resolve: (outcome: PrintOutcome) => void;
}

/** Lo que sigue (o puede seguir) en la cola de Windows. */
interface Stuck {
  readonly papers: readonly string[];
  /** Sus filas en `order_prints`. */
  readonly prints: readonly string[];
  /** No se supo si llegó a la cola: que ya no esté no quiere decir que salió. */
  readonly uncertain: boolean;
  /** Ya se pidió borrarlo y Windows todavía no termina. */
  readonly deleting: boolean;
}

export class PrintingService implements Printer {
  readonly #now: () => number;
  #link: { state: PrinterState; detail: string | null };
  #waiting: Entry[] = [];
  #sending = false;
  #cancelling = false;
  #stuck: Stuck | null = null;
  #failures: string[] = [];
  #timer: NodeJS.Timeout | undefined;
  #stopped = true;
  /** Sube con cada envío, cancelación o cambio de impresora: una revisión que empezó antes ya no cuenta. */
  #epoch = 0;
  #samples = 0;
  #lastStatus = '';
  #lastFlags = '';

  constructor(private readonly deps: PrintingDeps) {
    this.#now = deps.now ?? Date.now;
    this.#link = { state: this.#name() === null ? 'unconfigured' : 'checking', detail: null };
  }

  get configured(): boolean {
    return this.#name() !== null;
  }

  /** Empieza a vigilar. También encuentra lo que una corrida anterior haya dejado atorado en la cola de Windows. */
  start(): void {
    this.#stopped = false;
    void this.check();
  }

  stop(): void {
    this.#stopped = true; // la base se cierra enseguida: lo que esté en curso ya no la lee
    clearTimeout(this.#timer);
    for (const entry of this.#waiting) this.deps.log.warn(`[impresión] se cerró la app sin imprimir: ${describeJob(entry.job)}`);
  }

  status(): PrinterStatus {
    const notices: PrinterNotice[] = [];
    if (this.#stuck) notices.push({ kind: 'stuck', title: 'La impresora no respondió', detail: this.#stuckDetail(this.#stuck) });
    if (this.#failures.length > 0) notices.push({ kind: 'failed', title: 'Revisa estas impresiones', detail: this.#failures.join(' ') });
    return { printer: this.#name(), state: this.#stuck ? 'disconnected' : this.#link.state, detail: this.#link.detail, notices };
  }

  print(job: PrintJob): Promise<PrintOutcome> {
    if (!this.configured) {
      return Promise.resolve({ result: 'unconfigured', message: 'No hay impresora elegida en esta caja.' });
    }
    return new Promise((resolve) => {
      this.#waiting.push({ job, requestedAt: this.#now(), resolve });
      this.#changed(); // si hay algo atorado, el aviso dice también qué está en espera
      this.#ordersChanged();
      void this.#pump();
    });
  }

  kitchenState(orderId: string): KitchenState {
    if (this.#waiting.some(({ job }) => job.kitchen !== null && job.order?.id === orderId)) return 'pending';
    return kitchenStateOf(this.deps.db, orderId, this.#stuck?.prints ?? []);
  }

  /** Diagnóstico: pasa por el mismo camino que una venta, sin tocar la base. */
  printSample(): Promise<PrintOutcome> {
    this.#samples += 1;
    const order = sampleOrder(this.#samples, new Date(this.#now()));
    return this.print({ ...newOrderJob(order, { printTicket: true }), label: `Prueba ${this.#samples}`, order: null });
  }

  /** Diagnóstico: las banderas de Windows sin traducir. */
  async readFlags(): Promise<string> {
    const name = this.#name();
    if (name === null) throw new PosError('CONFLICTO', 'Primero elige la impresora de esta caja.');
    let text: string;
    try {
      text = formatReading(await this.deps.driver.status(name));
    } catch (err) {
      text = this.#explain(err);
    }
    this.deps.log.info(`[impresión] lectura a mano: ${text}`);
    return text;
  }

  list(): Promise<PrinterSummary[]> {
    return this.deps.listPrinters();
  }

  async select(printer: string): Promise<PrinterStatus> {
    // El nombre llega de la ventana: solo vale si Windows lo tiene instalado.
    if (!(await this.deps.listPrinters()).some((p) => p.name === printer)) {
      throw new PosError('NO_ENCONTRADO', 'Esa impresora ya no está instalada. Actualiza la lista.');
    }
    if (this.#sending || this.#cancelling || this.#stuck || this.#waiting.length > 0) {
      throw new PosError('CONFLICTO', 'Hay una impresión pendiente. Espera a que salga o cancélala.');
    }
    const at = new Date(this.#now()).toISOString();
    this.deps.db.transaction((tx) => {
      const before = getSetting(tx, 'printer_name');
      setSetting(tx, 'printer_name', printer, at);
      // Lo que una corrida anterior mandó a la otra impresora ya no se puede revisar: no se sabe si salió.
      resolvePrints(tx, pendingPrints(tx).ids, 'unknown', at);
      writeAudit(tx, { action: 'impresora.elegida', operatorId: this.deps.session.current()?.id ?? null, data: { impresora: printer, anterior: before } }, at);
    });
    this.#epoch += 1;
    this.#link = { state: 'checking', detail: null };
    this.#changed();
    await this.check();
    return this.status();
  }

  dismissNotice(): PrinterStatus {
    this.#failures = [];
    this.#changed();
    return this.status();
  }

  /** Borra de Windows lo atorado y descarta lo que espera: nada de eso sale después ni abre el cajón. Dice qué no salió. */
  async cancelPending(): Promise<PrinterStatus> {
    const name = this.#name();
    const stuck = this.#stuck;
    if (!stuck || this.#cancelling || name === null) return this.status();
    this.#cancelling = true;
    this.#epoch += 1;
    const waiting = this.#waiting.splice(0);
    const discarded = waiting.map((entry) => describeJob(entry.job));
    for (const entry of waiting) entry.resolve({ result: 'cancelled', message: 'Se canceló antes de imprimir.' });
    if (waiting.length > 0) this.#ordersChanged();
    let result: string;
    try {
      const { found, gone } = await this.deps.driver.cancel(name);
      if (!gone) {
        // Se queda el aviso, con todo lo que ya no va a salir. Cuando Windows termine, la revisión lo cierra.
        this.#stuck = { papers: [...stuck.papers, ...discarded], prints: stuck.prints, uncertain: false, deleting: true };
        this.#resolve(stuck.prints, 'cancelled'); // desde ahora, para que un reinicio no lo cuente como que salió
        result = 'Windows sigue borrando';
      } else {
        this.#stuck = null;
        // Con 0 encontrados, lo atorado salió justo antes de cancelar (o nunca llegó a la cola).
        if (found > 0 || stuck.deleting) {
          this.#resolve(stuck.prints, 'cancelled');
          this.#fail(`Se canceló. No salió: ${[...stuck.papers, ...discarded].join(', ')}.`);
        } else {
          this.#resolve(stuck.prints, stuck.uncertain ? 'unknown' : 'printed');
          if (stuck.uncertain) this.#fail(`${UNKNOWN}: ${stuck.papers.join(', ')}.`);
          if (discarded.length > 0) this.#fail(`Se canceló. No salió: ${discarded.join(', ')}.`);
        }
        result = `borrados ${found}`;
      }
    } catch (err) {
      // No se detiene la caja por esto: se suelta lo atorado y se dice la verdad.
      this.#stuck = null;
      this.#resolve(stuck.prints, 'unknown');
      this.#fail(`No se pudo cancelar: ${stuck.papers.join(', ')}. Puede salir más tarde.`);
      if (discarded.length > 0) this.#fail(`No salió: ${discarded.join(', ')}.`);
      result = this.#explain(err);
    }
    this.#cancelling = false;
    const papers = [...stuck.papers, ...discarded];
    this.deps.log.info(`[impresión] cancelar: ${papers.join(', ')} resultado=${result}`);
    this.deps.audit({ action: 'impresion.cancelada', operatorId: this.deps.session.current()?.id ?? null, data: { papeles: papers, resultado: result } });
    this.#changed();
    this.#schedule();
    void this.#pump();
    return this.status();
  }

  /** Le pregunta a Windows por la impresora y por los trabajos de esta caja. */
  async check(): Promise<void> {
    const name = this.#name();
    if (name !== null && !this.#sending && !this.#cancelling) {
      const epoch = this.#epoch;
      let reading: QueueReading | null = null;
      let error: string | null = null;
      try {
        reading = await this.deps.driver.status(name);
      } catch (err) {
        error = this.#explain(err);
      }
      if (epoch === this.#epoch && !this.#stopped) this.#apply(reading, error);
    }
    this.#schedule();
  }

  // ---------------------------------------------------------------- privados

  #apply(reading: QueueReading | null, error: string | null): void {
    if (reading) {
      this.#read(reading);
      if (reading.jobs === 0 && this.#stuck) {
        const { papers, prints, uncertain, deleting } = this.#stuck;
        this.#stuck = null;
        this.#resolve(prints, uncertain ? 'unknown' : 'printed');
        if (deleting) this.#fail(`Se canceló. No salió: ${papers.join(', ')}.`);
        else if (uncertain) this.#fail(`${UNKNOWN}: ${papers.join(', ')}.`);
        this.deps.log.info(`[impresión] ya no está en la cola: ${papers.join(', ')}`);
      } else if (reading.jobs > 0 && !this.#stuck) {
        const { ids, papers } = pendingPrints(this.deps.db);
        this.#stuck = { papers: papers.length > 0 ? papers : ['una impresión anterior'], prints: ids, uncertain: false, deleting: false };
        this.deps.log.warn(`[impresión] había ${reading.jobs} en la cola que esta corrida no mandó`);
      }
      // Nada en la cola y nada en curso: lo que dejó pendiente una corrida anterior ya no está, y no se sabe si salió.
      if (reading.jobs === 0) this.#resolve(pendingPrints(this.deps.db).ids, 'unknown');
    } else {
      this.#link = { state: 'disconnected', detail: error };
    }
    this.#changed();
    void this.#pump();
  }

  /** Manda lo que espera, de uno en uno, hasta que no haya más o algo se atore. */
  async #pump(): Promise<void> {
    if (this.#sending) return;
    this.#sending = true;
    try {
      while (!this.#stuck && !this.#cancelling && !this.#stopped) {
        const entry = this.#waiting.shift();
        if (!entry) break;
        this.#epoch += 1;
        const outcome = await this.#send(entry);
        this.#changed();
        entry.resolve(outcome);
      }
    } finally {
      this.#sending = false;
      this.#schedule();
    }
  }

  async #send({ job: requested, requestedAt }: Entry): Promise<PrintOutcome> {
    const late = requested.drawer && this.#now() - requestedAt > DRAWER_MAX_WAIT_MS;
    const job = late ? { ...requested, drawer: false } : requested;
    const papers = describeJob(requested);
    if (late && !job.ticket && !job.kitchen) {
      this.#fail(`El cajón no se abrió: ${requested.label}.`);
      return { result: 'failed', message: 'El cajón no se abrió: la impresora tardó en responder.' };
    }
    const prints = this.#record(job);
    const started = performance.now();
    const entry = (result: string, reading: QueueReading | null) =>
      `[impresión] ${papers}${late ? ' sin cajón por tardanza' : ''} resultado=${result} ms=${Math.round(performance.now() - started)}${reading ? ` ${formatReading(reading)}` : ''}`;
    try {
      const { result, reading } = await this.deps.driver.send(this.#name()!, jobBytes(job), job.label);
      if (reading) this.#read(reading);
      else if (result === 'printed') this.#link = { state: 'ready', detail: null };
      if (result === 'printed') {
        this.#resolve(prints, 'printed');
        this.deps.log.info(entry(result, reading));
        return { result, message: 'Windows lo entregó a la impresora.' };
      }
      this.deps.log.warn(entry(result, reading));
      if (result === 'cancelled') {
        this.#resolve(prints, 'cancelled');
        this.#fail(`Alguien canceló desde Windows: ${papers}.`);
        return { result, message: 'Alguien lo canceló desde Windows.' };
      }
      this.#stuck = { papers: [papers], prints, uncertain: false, deleting: false };
      return { result, message: 'La impresora no respondió.' };
    } catch (err) {
      const message = this.#explain(err);
      this.deps.log.error(entry(`falló (${err instanceof PrintError ? err.reason : 'inesperado'})`, null));
      this.#link = { state: 'disconnected', detail: message };
      if (err instanceof PrintError && err.uncertain) {
        this.#stuck = { papers: [papers], prints, uncertain: true, deleting: false };
        return { result: 'stuck', message };
      }
      this.#resolve(prints, 'failed');
      this.#fail(`No salió: ${papers}.`);
      return { result: 'failed', message };
    }
  }

  /** Si no se puede anotar, se imprime igual: la venta va primero. */
  #record(job: PrintJob): string[] {
    try {
      return recordSend(this.deps.db, job, new Date(this.#now()).toISOString());
    } catch (err) {
      this.deps.log.error(`[impresión] no se pudo anotar el envío: ${describeJob(job)}`, err);
      return [];
    }
  }

  /** Con la app cerrándose no se toca la base: queda pendiente y se resuelve al arrancar. */
  #resolve(prints: readonly string[], result: PrintResolution): void {
    if (prints.length === 0 || this.#stopped) return;
    try {
      resolvePrints(this.deps.db, prints, result, new Date(this.#now()).toISOString());
    } catch (err) {
      this.deps.log.error(`[impresión] no se pudo anotar el resultado: ${result}`, err);
    }
    this.#ordersChanged();
  }

  #ordersChanged(): void {
    if (!this.#stopped) this.deps.onOrdersChanged?.();
  }

  #read(reading: QueueReading): void {
    const problem = printerProblem(reading);
    this.#link = { state: problem === null ? 'ready' : 'disconnected', detail: problem };
    const flags = `${reading.printerStatus}/${reading.attributes}/${reading.jobs}/${reading.jobStatus}`;
    if (flags !== this.#lastFlags) this.deps.log.info(`[impresión] estado: ${problem ?? 'conectada'} ${formatReading(reading)}`);
    this.#lastFlags = flags;
  }

  #stuckDetail({ papers, deleting }: Stuck): string {
    if (deleting) return `Windows no ha terminado de cancelar: ${papers.join(', ')}. Apaga la impresora y vuelve a prenderla.`;
    const waiting = this.#waiting.map((entry) => describeJob(entry.job));
    return [
      `No ha salido: ${papers.join(', ')}.`,
      ...(waiting.length > 0 ? [`En espera: ${waiting.join(', ')}.`] : []),
      'Revisa que esté prendida y conectada. Al arreglarla, sale sola.',
    ].join(' ');
  }

  #fail(text: string): void {
    this.#failures = [...this.#failures, text].slice(-MAX_FAILURES);
  }

  #explain(err: unknown): string {
    if (err instanceof PrintError) return err.message;
    this.deps.log.error('[impresión] error inesperado', err);
    return UNEXPECTED;
  }

  #name(): string | null {
    return getSetting(this.deps.db, 'printer_name');
  }

  #changed(): void {
    if (this.#stopped) return;
    const status = this.status();
    const key = JSON.stringify(status);
    if (key === this.#lastStatus) return;
    this.#lastStatus = key;
    this.deps.emit(status);
  }

  #schedule(): void {
    clearTimeout(this.#timer);
    if (this.#stopped) return;
    this.#timer = setTimeout(() => { void this.check(); }, this.#stuck ? STUCK_CHECK_MS : IDLE_CHECK_MS);
  }
}
