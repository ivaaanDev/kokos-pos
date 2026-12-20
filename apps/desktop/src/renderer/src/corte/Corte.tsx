// Corte: lo cobrado, el efectivo que debe haber en el cajón, lo que falta por cobrar, y las entradas y salidas. Con la caja cerrada,
// aquí se abre. Sin `caja.verEsperado`, main no manda importes y solo se ve cuántos pedidos faltan por cobrar.
// Contar y cerrar llegan en la E3b.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { can, formatDate, formatMXN, type CashCutView, type CashMovementType } from '@pos/core';
import type { CurrentOperator } from '@pos/contracts';
import { Button, Card, type NoticeInput } from '@pos/ui';
import { call, onEvent } from '../lib/ipc';
import { AbrirCajaCard } from './AbrirCaja';
import { collectedRows, collectedTitle, drawerRows, movementRows, openedText, receivablesText, signed, type Row } from './cuentas';
import { MovimientoDialog } from './MovimientoDialog';
import type { Caja } from './useCaja';

/** Las cuentas se vuelven a leer cuando cambia la caja o un pedido. */
function useCut(sessionId: string | null, onError: (err: unknown) => void): CashCutView | null {
  const [view, setView] = useState<CashCutView | null>(null);
  /** Solo cuenta la última lectura: una anterior puede contestar después. */
  const latest = useRef(0);
  useEffect(() => {
    const load = (): void => {
      const turn = ++latest.current;
      call('cash.cut').then((next) => { if (turn === latest.current) setView(next); }, onError);
    };
    load();
    const off = [onEvent('cash.changed', load), onEvent('orders.changed', load)];
    return () => off.forEach((stop) => stop());
  }, [sessionId, onError]);
  return view;
}

function Sums({ title, rows, totalLabel, total }: { readonly title: string; readonly rows: readonly Row[]; readonly totalLabel: string; readonly total: string }) {
  return (
    <section className="k-card" aria-label={title}>
      <h3 className="k-section">{title}</h3>
      {rows.map(({ label, amount }) => <div key={label} className="corte-row"><span>{label}</span><span className="k-amount">{amount}</span></div>)}
      <hr />
      <div className="corte-row corte-row--total"><span>{totalLabel}</span><output className="k-title">{total}</output></div>
    </section>
  );
}

export function Corte({ operator, branch, caja, show, onError, onOrders }: {
  readonly operator: CurrentOperator;
  /** «Sucursal Centro». */
  readonly branch: string;
  readonly caja: Caja;
  readonly show: (notice: NoticeInput) => void;
  /** Estable entre dibujos. */
  readonly onError: (err: unknown) => void;
  /** Abre Comandas. null si el usuario no la tiene. */
  readonly onOrders: (() => void) | null;
}) {
  const view = useCut(caja.session?.id ?? null, onError);
  const [moving, setMoving] = useState<CashMovementType | null>(null);
  const { session } = caja;
  const nowIso = new Date().toISOString();

  let content: ReactNode;
  if (session === undefined || (session && !view)) content = <p>Cargando…</p>;
  else if (!session || !view) content = <AbrirCajaCard operator={operator} show={show} onOpened={() => undefined} />;
  else {
    const { cut, receivables } = view;
    content = (
      <>
        {cut && (
          <div className="corte-sums">
            <Sums title={collectedTitle(session.openedAt, nowIso)} rows={collectedRows(cut)} totalLabel="Total" total={signed(cut.netCents)} />
            <Sums title="Efectivo en el cajón" rows={drawerRows(cut)} totalLabel="Esperado" total={signed(cut.expectedCents)} />
          </div>
        )}
        <section className="k-card corte-owed" aria-label="Por cobrar">
          <div className="k-stack">
            <h3 className="k-section">Por cobrar</h3>
            <span className="corte-muted">{receivablesText(receivables.count)}</span>
          </div>
          {receivables.amountCents !== null && <output className="k-title k-num">{formatMXN(receivables.amountCents)}</output>}
          {onOrders && receivables.count > 0 && <Button onPress={onOrders}>Ver pedidos</Button>}
        </section>
        {cut && cut.movements.length > 0 && (
          <Card title="Entradas y salidas">
            <ul className="corte-moves">
              {movementRows(cut.movements, nowIso).map(({ id, name, detail, amount }) => (
                <li key={id} className="corte-row">
                  <span className="k-stack"><span className="corte-moves__name">{name}</span><span className="k-detail k-num">{detail}</span></span>
                  <span className="k-amount">{amount}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </>
    );
  }

  return (
    <div className="corte">
      <header className="corte__header">
        <div className="k-stack">
          <h2 className="k-section">Corte</h2>
          <span className="k-detail k-num">{[formatDate(nowIso), branch, ...(session ? [openedText(session, nowIso)] : [])].join(' · ')}</span>
        </div>
        {session && can(operator, 'caja.entrada') && <Button onPress={() => setMoving('entrada')}>Registrar entrada</Button>}
        {session && can(operator, 'caja.salida') && <Button onPress={() => setMoving('salida')}>Registrar salida</Button>}
      </header>
      {content}
      {moving !== null && <MovimientoDialog type={moving} show={show} onClose={() => setMoving(null)} />}
    </div>
  );
}
