// «Cuenta el efectivo», a la derecha de Corte. Empezar a contar abre el cajón, una sola vez por caja abierta; después se captura
// lo contado y se cierra. La diferencia de aquí es para verla: la que vale la calcula main al cerrar.

import { useRef, useState } from 'react';
import { cashDifference, compareCash, formatMXN, parsePesos, type CashComparison } from '@pos/core';
import type { CashSessionSummary } from '@pos/contracts';
import { Button, CircleAlert, CircleCheck, Dialog, Icon, InlineMessage, TextField, TriangleAlert, type LucideIcon, type NoticeInput } from '@pos/ui';
import { call, errorMessage } from '../lib/ipc';
import { closedNotice, countNotice, differenceText, signed } from './cuentas';
import { Line } from './Tarjetas';

const RESULT: Readonly<Record<CashComparison, { readonly label: string; readonly icon: LucideIcon }>> = {
  faltan: { label: 'Faltan', icon: CircleAlert }, sobran: { label: 'Sobran', icon: TriangleAlert }, cuadra: { label: 'Cuadra', icon: CircleCheck },
};
const BLIND = 'La diferencia la revisa quien tenga permiso.';

interface Props {
  readonly session: CashSessionSummary;
  /** null sin `caja.verEsperado`. */
  readonly expectedCents: number | null;
  readonly show: (notice: NoticeInput) => void;
}

export function ContarPanel({ session, expectedCents, show }: Props) {
  const [text, setText] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [isStarting, setStarting] = useState(false);
  /** Lo contado, mientras se confirma. */
  const [closing, setClosing] = useState<number | null>(null);
  const countedCents = parsePesos(text);

  // Dos toques seguidos no importan: main abre el cajón solo la primera vez.
  const start = async (): Promise<void> => {
    setStarting(true);
    setError(null);
    try {
      const notice = countNotice((await call('cash.count', { id: session.id })).drawer);
      if (notice) show(notice);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  };
  const confirm = (): void => {
    if (countedCents === null) setFieldError('Escribe cuánto contaste, por ejemplo 4060. Si no hay nada, escribe 0.');
    else setClosing(countedCents);
  };

  return (
    <section className="venta-order corte-count" aria-labelledby="contar-title">
      <div className="corte-count__content corte-fields">
        <div className="k-stack">
          <h2 id="contar-title" className="k-section">Cuenta el efectivo</h2>
          <p className="corte-fields__hint">
            {session.isCounting ? 'Cuenta billetes y monedas del cajón y escribe el total.' : 'Al empezar se abre el cajón. Solo se abre una vez por corte.'}
          </p>
        </div>
        {session.isCounting && (
          <>
            <TextField
              label="Efectivo contado" value={text} error={fieldError} inputMode="decimal" autoComplete="off" autoFocus
              onChange={(value) => { setText(value); setFieldError(undefined); }}
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.repeat) confirm(); }}
            />
            {expectedCents === null ? <p className="corte-fields__hint">{BLIND}</p> : countedCents !== null && <Difference expectedCents={expectedCents} countedCents={countedCents} />}
          </>
        )}
        {error !== null && <InlineMessage kind="error">{error}</InlineMessage>}
      </div>
      <div className="venta-order__footer">
        {session.isCounting
          ? <Button variant="primary" onPress={confirm}>Cerrar corte</Button>
          : <Button variant="primary" pendingLabel={isStarting ? 'Abriendo el cajón…' : undefined} onPress={() => { void start(); }}>Empezar a contar</Button>}
      </div>
      {closing !== null && <CerrarDialog id={session.id} countedCents={closing} expectedCents={expectedCents} show={show} onClose={() => setClosing(null)} />}
    </section>
  );
}

function Difference({ expectedCents, countedCents }: { readonly expectedCents: number; readonly countedCents: number }) {
  const difference = cashDifference(countedCents, expectedCents);
  const result = compareCash(difference);
  return (
    <div className="corte-count__result" role="status">
      <Line label="Esperado" amount={signed(expectedCents)} />
      <Line label="Contado" amount={formatMXN(countedCents)} />
      <hr />
      <span className={`corte-count__label corte-count__label--${result}`}><Icon icon={RESULT[result].icon} />{RESULT[result].label}</span>
      {result !== 'cuadra' && <span className="k-total">{formatMXN(Math.abs(difference))}</span>}
    </div>
  );
}

function CerrarDialog({ id, countedCents, expectedCents, show, onClose }: {
  readonly id: string;
  readonly countedCents: number;
  readonly expectedCents: number | null;
  readonly show: Props['show'];
  readonly onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isClosing, setClosing] = useState(false);
  /** Además del estado: dos toques seguidos no alcanzan a ver el cambio de estado. */
  const closing = useRef(false);

  const submit = async (): Promise<void> => {
    if (closing.current) return;
    closing.current = true;
    setClosing(true);
    setError(null);
    try {
      show(closedNotice(await call('cash.close', { id, countedCents })));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setClosing(false);
      closing.current = false;
    }
  };

  return (
    <Dialog
      title="¿Cerrar el corte?" isOpen onClose={() => { if (!closing.current) onClose(); }}
      actions={<>
        <Button variant="ghost" isDisabled={isClosing} onPress={onClose}>Volver</Button>
        <Button variant="primary" pendingLabel={isClosing ? 'Cerrando…' : undefined} onPress={() => { void submit(); }}>Cerrar corte</Button>
      </>}
    >
      <div className="corte-fields">
        <p>Se imprime con espacio para las firmas. Después ya no se puede cambiar.</p>
        {expectedCents === null ? (
          <div className="k-stack">
            <span className="corte-muted">Contado</span>
            <span className="k-total">{formatMXN(countedCents)}</span>
            <span className="corte-muted">{BLIND}</span>
          </div>
        ) : (
          <div className="corte-count__result">
            <Line label="Esperado" amount={signed(expectedCents)} />
            <Line label="Contado" amount={formatMXN(countedCents)} />
            <Line label="Diferencia" amount={differenceText(cashDifference(countedCents, expectedCents))} />
          </div>
        )}
        {error !== null && <InlineMessage kind="error">{error}</InlineMessage>}
      </div>
    </Dialog>
  );
}
