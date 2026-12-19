// Estado de la impresora y sus avisos. Solo texto: la barra de estado (DISENO, «Marco de la caja») llega con la B2 y la E1.
// Un aviso nunca mueve el foco: quien está escribiendo sigue escribiendo.

import { useEffect, useState } from 'react';
import type { PrinterState, PrinterStatus } from '@pos/contracts';
import { call, errorMessage, onEvent } from './ipc';

const LABEL: Readonly<Record<PrinterState, string>> = {
  unconfigured: 'Impresora sin elegir',
  checking: 'Revisando la impresora…',
  ready: 'Impresora conectada', // no «lista»: Windows no dice si hay papel (ADR-015)
  disconnected: 'Impresora desconectada',
};

export function EstadoImpresora() {
  const [status, setStatus] = useState<PrinterStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const off = onEvent('printer.changed', setStatus);
    // Si el evento llega antes que la respuesta, gana el evento.
    call('printer.status').then((first) => setStatus((prev) => prev ?? first), (err: unknown) => setError(errorMessage(err)));
    return off;
  }, []);

  const act = async (channel: 'printer.cancelPending' | 'printer.dismissNotice') => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await call(channel));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="status">
      {status ? <p>{LABEL[status.state]}{status.detail ? ` · ${status.detail}` : ''}</p> : null}
      {status?.notices.map((notice) => (
        <div key={notice.kind} className="subcard">
          <p><strong>{notice.title}</strong></p>
          <p>{notice.detail}</p>
          {notice.kind === 'stuck'
            ? <button type="button" disabled={busy} onClick={() => { void act('printer.cancelPending'); }}>Cancelar impresión</button>
            : <button type="button" disabled={busy} onClick={() => { void act('printer.dismissNotice'); }}>Cerrar aviso</button>}
        </div>
      ))}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </div>
  );
}
