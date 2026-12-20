// Abrir la caja, entradas y salidas, y sus cuentas al momento. De Mostrador (services/corte.ts), con las reglas de Koko's.
//   - Cada registro y su bitácora van en la misma transacción.
//   - El UUID viene de la ventana: repetir la petición responde lo guardado, sin abrir otra vez el cajón; con otros datos,
//     CONFLICTO.
//   - El cajón se abre porque entra o sale efectivo (REGLAS, «Impresión»): con fondo mayor que $0.00, entradas y salidas.
// Los permisos los exige el canal (handlers.ts). Qué se ve de las cuentas depende de `caja.verEsperado` y se decide aquí.

import { eq } from 'drizzle-orm';
import { businessDate, can, redactCashCut, sumCents, type CashCutView, type CashMovementType, type OutflowKind } from '@pos/core';
import type { CashDone, CashSessionSummary, CurrentOperator, MoveInInput, MoveOutInput, OpenCashInput, PaperStatus } from '@pos/contracts';
import type { Db } from '../db';
import { cashMovements, cashSessions, operators } from '../db/schema';
import type { Printer } from '../devices/printer';
import { PosError } from '../errors';
import type { Logger } from '../log';
import { writeAudit } from './audit';
import type { Clock } from './auth';
import { cutOf, openCash, requireCash, requireOpenCash } from './cash-session';
import type { OrderService } from './orders';
import { requireStation } from './station';

export interface CashDeps {
  readonly db: Db;
  readonly session: { current(): CurrentOperator | null };
  readonly orders: Pick<OrderService, 'listOpen'>;
  readonly printer: Pick<Printer, 'configured' | 'print'>;
  readonly log: Pick<Logger, 'error'>;
  /** Se abrió la caja, o entró o salió efectivo sin una venta. */
  readonly onChanged?: () => void;
  readonly now?: Clock;
}

const REUSED = 'Ese registro ya está guardado con otros datos.';

export class CashService {
  constructor(private readonly deps: CashDeps) {}

  /** La caja abierta, o null si está cerrada. */
  status(): CashSessionSummary | null {
    const open = openCash(this.deps.db);
    if (!open) return null;
    const openedBy = this.deps.db.select({ name: operators.name }).from(operators).where(eq(operators.id, open.openedBy)).get();
    return { id: open.id, openedAt: open.openedAt, openedByName: openedBy?.name ?? '' };
  }

  /** Las cuentas de la caja abierta, o null si está cerrada. A quien no puede ver lo esperado le llegan sin importes. */
  cut(): CashCutView | null {
    const actor = this.#actor();
    const open = openCash(this.deps.db);
    if (!open) return null;
    const owed = this.deps.orders.listOpen().filter((order) => order.balanceCents > 0);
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
    return { drawer: label === null ? 'none' : this.#openDrawer(label) };
  }

  /** No espera a la impresora ni lanza: el registro ya quedó. */
  #openDrawer(label: string): PaperStatus {
    if (!this.deps.printer.configured) return 'unconfigured';
    this.deps.printer.print({ label, ticket: null, kitchen: null, drawer: true, order: null })
      .catch((err: unknown) => this.deps.log.error(`[caja] cajón: ${label}`, err));
    return 'queued';
  }
}
