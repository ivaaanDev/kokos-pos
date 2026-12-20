// Corte: lo cobrado, el efectivo que debe haber en el cajón, lo que falta por cobrar, y las entradas y salidas. A la derecha se
// cuenta y se cierra. Con la caja cerrada, aquí se abre. Sin `caja.verEsperado`, main no manda importes y solo se ve cuántos
// pedidos faltan por cobrar.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { can, formatDate, formatMXN, type CashCutView, type CashMovementType } from '@pos/core';
import type { CurrentOperator } from '@pos/contracts';
import { Button, type NoticeInput } from '@pos/ui';
import { call, onEvent } from '../lib/ipc';
import { AbrirCajaCard } from './AbrirCaja';
import { ContarPanel } from './ContarPanel';
import { CortesAnteriores } from './CortesAnteriores';
import { collectedTitle, openedText, receivablesText } from './cuentas';
import { MovimientoDialog } from './MovimientoDialog';
import { Movements, Sums } from './Tarjetas';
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
  const [isHistory, setHistory] = useState(false);
  const { session } = caja;
  const nowIso = new Date().toISOString();

  if (isHistory) return <CortesAnteriores show={show} onError={onError} onBack={() => setHistory(false)} />;

  let content: ReactNode;
  if (session === undefined || (session && !view)) content = <p>Cargando…</p>;
  else if (!session || !view) content = <AbrirCajaCard operator={operator} show={show} onOpened={() => undefined} />;
  else {
    const { cut, receivables } = view;
    content = (
      <>
        {cut && <Sums cut={cut} title={collectedTitle(session.openedAt, nowIso)} />}
        <section className="k-card corte-owed" aria-label="Por cobrar">
          <div className="k-stack">
            <h3 className="k-section">Por cobrar</h3>
            <span className="corte-muted">{receivablesText(receivables.count)}</span>
          </div>
          {receivables.amountCents !== null && <output className="k-title k-num">{formatMXN(receivables.amountCents)}</output>}
          {onOrders && receivables.count > 0 && <Button onPress={onOrders}>Ver pedidos</Button>}
        </section>
        {cut && <Movements movements={cut.movements} nowIso={nowIso} />}
      </>
    );
  }

  const page = (
    <div className="corte-page">
      <div className="corte">
        <header className="corte__header">
          <div className="k-stack">
            <h2 className="k-section">Corte</h2>
            <span className="k-detail k-num">{[formatDate(nowIso), branch, ...(session ? [openedText(session, nowIso)] : [])].join(' · ')}</span>
          </div>
          {can(operator, 'caja.verEsperado') && <Button variant="ghost" onPress={() => setHistory(true)}>Cortes anteriores</Button>}
          {session && can(operator, 'caja.entrada') && <Button onPress={() => setMoving('entrada')}>Registrar entrada</Button>}
          {session && can(operator, 'caja.salida') && <Button onPress={() => setMoving('salida')}>Registrar salida</Button>}
        </header>
        {content}
        {moving !== null && <MovimientoDialog type={moving} show={show} onClose={() => setMoving(null)} />}
      </div>
    </div>
  );
  if (!session || !view || !can(operator, 'caja.corte')) return page;
  return (
    <div className="venta">
      {page}
      <ContarPanel key={session.id} session={session} expectedCents={view.cut?.expectedCents ?? null} show={show} />
    </div>
  );
}
