// Abrir la caja, entradas y salidas, sus cuentas al momento, y el corte: contar, cerrar y los anteriores. De Mostrador (services/corte.ts), con las reglas de Koko's.
//   - Cada registro y su bitácora van en la misma transacción.
//   - El UUID viene de la ventana: repetir la petición responde lo guardado, sin abrir otra vez el cajón; con otros datos,
//     CONFLICTO.
//   - El cajón se abre porque entra o sale efectivo (REGLAS, «Impresión»): con fondo mayor que $0.00, entradas y salidas, y
//     al empezar a contar, una sola vez por caja abierta. El papel del corte sale sin cajón.
//   - Cerrar guarda la foto completa. Después, fuera de la transacción, salen el papel y el respaldo: si fallan, sigue cerrado.
// Los permisos los exige el canal (handlers.ts). Qué se ve de las cuentas depende de `caja.verEsperado` y se decide aquí.

import { and, desc, eq, isNotNull } from 'drizzle-orm';
import {
  businessDate, can, cashDifference, formatDate, redactCashCut, redactSnapshot, sumCents,
  type CashCutView, type CashMovementType, type CashSnapshot, type ClosedCutView, type OutflowKind,
} from '@pos/core';
import type {
  CashDone, CashSessionSummary, CloseCashInput, ClosedCash, ClosedCashSummary, CurrentOperator, MoveInInput, MoveOutInput, OpenCashInput, OrderSummary, PaperStatus,
} from '@pos/contracts';
import type { Db } from '../db';
import { cashMovements, cashSessions, operators } from '../db/schema';
import type { Printer, PrintJob } from '../devices/printer';
import { PosError } from '../errors';
import type { Logger } from '../log';
import { writeAudit } from './audit';
import type { Clock, Tx } from './auth';
import { cutOf, openCash, requireCash, requireOpenCash } from './cash-session';
import { buildCutReceipt } from './cut-receipt';
import type { OrderService } from './orders';
import { requireStation } from './station';

export interface CashDeps {
  readonly db: Db;
  readonly session: { current(): CurrentOperator | null };
  readonly orders: Pick<OrderService, 'listOpen'>;
  readonly printer: Pick<Printer, 'configured' | 'print'>;
  readonly log: Pick<Logger, 'error'>;
  /** Se abrió o se cerró la caja, o entró o salió efectivo sin una venta. */
  readonly onChanged?: () => void;
  /** El corte ya quedó guardado. Aquí se conecta el respaldo. */
  readonly onClosed?: () => void;
  readonly now?: Clock;
}

const REUSED = 'Ese registro ya está guardado con otros datos.';
/** Cuántos salen en «Cortes anteriores». */
export const MAX_HISTORY = 60;

export class CashService {
  constructor(private readonly deps: CashDeps) {}

  /** La caja abierta, o null si está cerrada. */
  status(): CashSessionSummary | null {
    const open = openCash(this.deps.db);
    if (!open) return null;
    return { id: open.id, openedAt: open.openedAt, openedByName: nameOf(this.deps.db, open.openedBy), isCounting: open.countStartedAt !== null };
  }

  /** Las cuentas de la caja abierta, o null si está cerrada. A quien no puede ver lo esperado le llegan sin importes. */
  cut(): CashCutView | null {
    const actor = this.#actor();
    const open = openCash(this.deps.db);
    if (!open) return null;
    const owed = this.#owed();
    return redactCashCut({
      cut: cutOf(this.deps.db, open), receivables: { count: owed.length, amountCents: sumCents(owed.map((order) => order.balanceCents)) },
    }, can(actor, 'caja.verEsperado'));
  }

  open({ id, openingCents }: OpenCashInput): CashDone {
    const actor = this.#actor();
    const at = this.#now();
    const isNew = this.deps.db.transaction((tx) => {
      const saved = tx.select().from(cashSessions).where(eq(cashSessions.id, id)).get();
      if (saved) {
        if (saved.openingCents !== openingCents) throw new PosError('CONFLICTO', REUSED);
        return false;
      }
      if (openCash(tx)) throw new PosError('CONFLICTO', 'La caja ya está abierta.');
      tx.insert(cashSessions).values({ id, ...requireStation(tx), businessDate: businessDate(at), openingCents, openedBy: actor.id, openedAt: at }).run();
      writeAudit(tx, { action: 'caja.abierta', operatorId: actor.id, entity: 'cash_sessions', entityId: id, data: { fondo: openingCents } }, at);
      return true;
    }, { behavior: 'immediate' });
    return this.#done(isNew, openingCents > 0 ? 'Fondo inicial' : null);
  }

  moveIn(input: MoveInInput): CashDone {
    return this.#move('entrada', { ...input, kind: null });
  }

  moveOut(input: MoveOutInput): CashDone {
    return this.#move('salida', input);
  }

  #move(type: CashMovementType, input: MoveInInput & { readonly kind: OutflowKind | null }): CashDone {
    const actor = this.#actor();
    const at = this.#now();
    const { id, amountCents, kind } = input;
    const reason = input.reason.trim();
    const isNew = this.deps.db.transaction((tx) => {
      const saved = tx.select().from(cashMovements).where(eq(cashMovements.id, id)).get();
      if (saved) {
        if (saved.type !== type || saved.kind !== kind || saved.amountCents !== amountCents || saved.reason !== reason) throw new PosError('CONFLICTO', REUSED);
        return false;
      }
      const session = requireOpenCash(tx);
      if (type === 'salida') requireCash(tx, session, amountCents, can(actor, 'caja.verEsperado'));
      tx.insert(cashMovements).values({
        id, cashSessionId: session.id, ...requireStation(tx), type, kind, amountCents, reason, operatorId: actor.id, createdAt: at,
      }).run();
      writeAudit(tx, {
        action: `caja.${type}`, operatorId: actor.id, entity: 'cash_movements', entityId: id,
        data: { monto: amountCents, motivo: reason, ...(kind === null ? {} : { tipo: kind }) },
      }, at);
      return true;
    }, { behavior: 'immediate' });
    return this.#done(isNew, type === 'entrada' ? 'Entrada de efectivo' : 'Salida de efectivo');
  }

  /** «Cuenta el efectivo»: abre el cajón la primera vez, y solo esa. Se guarda en la caja, así que un reinicio no lo repite. */
  count(id: string): CashDone {
    const actor = this.#actor();
    const at = this.#now();
    const isNew = this.deps.db.transaction((tx) => {
      const open = openCash(tx);
      if (open?.id !== id) throw new PosError('CONFLICTO', 'Esa caja ya está cerrada.');
      if (open.countStartedAt !== null) return false;
      tx.update(cashSessions).set({ countStartedAt: at }).where(eq(cashSessions.id, id)).run();
      writeAudit(tx, { action: 'corte.contar', operatorId: actor.id, entity: 'cash_sessions', entityId: id }, at);
      return true;
    }, { behavior: 'immediate' });
    return this.#done(isNew, 'Contar el efectivo');
  }

  close({ id, countedCents }: CloseCashInput): ClosedCash {
    const actor = this.#actor();
    const at = this.#now();
    const { snapshot, isNew } = this.deps.db.transaction((tx): { snapshot: CashSnapshot; isNew: boolean } => {
      const row = tx.select().from(cashSessions).where(eq(cashSessions.id, id)).get();
      if (!row) throw new PosError('NO_ENCONTRADO', 'Esa caja no existe.');
      if (row.cutSummary !== null) {
        if (row.countedCents !== countedCents) throw new PosError('CONFLICTO', 'Ese corte ya está cerrado con otra cantidad.');
        return { snapshot: row.cutSummary, isNew: false };
      }
      const cut = cutOf(tx, row);
      const photo: CashSnapshot = {
        openedAt: row.openedAt, openedByName: nameOf(tx, row.openedBy), closedAt: at, closedByName: actor.name,
        cut, countedCents, differenceCents: cashDifference(countedCents, cut.expectedCents),
        receivables: this.#owed().map(({ folio, createdAt, customerName, balanceCents }) => ({ folio, createdAt, customerName, balanceCents })),
      };
      tx.update(cashSessions).set({ closedAt: at, closedBy: actor.id, countedCents, expectedCents: cut.expectedCents, cutSummary: photo })
        .where(eq(cashSessions.id, id)).run();
      writeAudit(tx, {
        action: 'caja.cerrada', operatorId: actor.id, entity: 'cash_sessions', entityId: id,
        data: { esperado: cut.expectedCents, contado: countedCents, diferencia: photo.differenceCents, porCobrar: photo.receivables.length },
      }, at);
      return { snapshot: photo, isNew: true };
    }, { behavior: 'immediate' });

    const view = redactSnapshot(snapshot, can(actor, 'caja.verEsperado'));
    const papers = isNew ? this.#print(() => cutJob(view, false)) : 'none';
    if (isNew) {
      this.deps.onChanged?.();
      this.deps.onClosed?.();
    }
    return { countedCents, differenceCents: view.differenceCents, papers };
  }

  // ---------------------------------------------------------------- cortes anteriores: siempre de la foto

  history(): ClosedCashSummary[] {
    return this.deps.db.select({ id: cashSessions.id, snapshot: cashSessions.cutSummary }).from(cashSessions)
      .where(isNotNull(cashSessions.closedAt)).orderBy(desc(cashSessions.closedAt)).limit(MAX_HISTORY).all()
      .flatMap(({ id, snapshot }) => (snapshot === null ? [] : [{
        id, openedAt: snapshot.openedAt, closedAt: snapshot.closedAt, closedByName: snapshot.closedByName,
        expectedCents: snapshot.cut.expectedCents, countedCents: snapshot.countedCents, differenceCents: snapshot.differenceCents,
      }]));
  }

  historyDetail(id: string): ClosedCutView {
    const row = this.deps.db.select({ snapshot: cashSessions.cutSummary }).from(cashSessions)
      .where(and(eq(cashSessions.id, id), isNotNull(cashSessions.closedAt))).get();
    if (!row?.snapshot) throw new PosError('NO_ENCONTRADO', 'Ese corte no existe.');
    return redactSnapshot(row.snapshot, can(this.#actor(), 'caja.verEsperado'));
  }

  /** Nunca abre el cajón. */
  reprint(id: string): { readonly papers: PaperStatus } {
    const view = this.historyDetail(id);
    writeAudit(this.deps.db, { action: 'corte.reimpreso', operatorId: this.#actor().id, entity: 'cash_sessions', entityId: id }, this.#now());
    return { papers: this.#print(() => cutJob(view, true)) };
  }

  /** Los pedidos con saldo: no son ingreso y pasan a la siguiente caja. */
  #owed(): Array<Omit<OrderSummary, 'kitchen'>> {
    return this.deps.orders.listOpen().filter((order) => order.balanceCents > 0);
  }

  #actor(): CurrentOperator {
    const actor = this.deps.session.current();
    if (!actor) throw new PosError('SIN_SESION', 'Inicia sesión para continuar.');
    return actor;
  }

  #now(): string {
    return new Date((this.deps.now ?? Date.now)()).toISOString();
  }

  /** Ya está guardado: avisa y, si se movió efectivo (`label`), abre el cajón. Un reintento no hace nada más. */
  #done(isNew: boolean, label: string | null): CashDone {
    if (!isNew) return { drawer: 'none' };
    this.deps.onChanged?.();
    return { drawer: label === null ? 'none' : this.#print(() => ({ label, ticket: null, kitchen: null, drawer: true, order: null })) };
  }

  /** No espera a la impresora ni lanza: el registro ya quedó. */
  #print(build: () => PrintJob): PaperStatus {
    if (!this.deps.printer.configured) return 'unconfigured';
    try {
      const job = build();
      this.deps.printer.print(job).catch((err: unknown) => this.deps.log.error(`[caja] impresión: ${job.label}`, err));
      return 'queued';
    } catch (err) {
      this.deps.log.error('[caja] no se pudo preparar la impresión', err);
      return 'failed';
    }
  }
}

const nameOf = (db: Db | Tx, id: string): string => db.select({ name: operators.name }).from(operators).where(eq(operators.id, id)).get()?.name ?? '';

/** El papel del corte. Sin cajón: ya se abrió al empezar a contar. */
const cutJob = (view: ClosedCutView, isReprint: boolean): PrintJob => ({
  label: `Corte del ${formatDate(view.openedAt)}`, ticket: buildCutReceipt(view, { isReprint }), kitchen: null, drawer: false, order: null,
});
