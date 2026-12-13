// Diagnóstico: pruebas manuales de los problemas de la v2. Hazlas en Windows: el problema del foco solo existe ahí.
// El diálogo nativo y la prueba de impresora también están en la app instalada; la caída de la ventana, solo en desarrollo.

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { PrinterSummary, PrintMethod } from '@pos/contracts';
import { call, errorMessage } from '../lib/ipc';

export function Diagnostico({ canCrash }: { canCrash: boolean }) {
  const [text, setText] = useState('');
  const fieldRef = useRef<HTMLInputElement>(null);
  const fieldId = useId();

  const nativeDialog = async () => {
    await call('diag.nativeDialog');
    fieldRef.current?.focus(); // como una operación real que deja el foco en un campo
  };

  return (
    <section aria-labelledby={`${fieldId}-title`}>
      <h2 id={`${fieldId}-title`}>Diagnóstico</h2>

      <h3>Foco después de un diálogo nativo</h3>
      <p>Abre el diálogo, ciérralo y escribe de inmediato. Debe escribir sin presionar Alt ni minimizar.</p>
      <label htmlFor={fieldId}>Escribe aquí al cerrar el diálogo</label>{' '}
      <input id={fieldId} ref={fieldRef} value={text} onChange={(e) => setText(e.target.value)} />{' '}
      <button type="button" onClick={() => { void nativeDialog(); }}>Abrir diálogo nativo</button>

      <PruebaImpresora />

      {canCrash ? (
        <>
          <h3>Caída de la ventana</h3>
          <p>Ctrl+R y F5 no hacen nada. Si la ventana se cae, se recarga sola.</p>
          <button type="button" onClick={() => { void call('diag.crashRenderer'); }}>Forzar caída de la ventana</button>
        </>
      ) : null}
    </section>
  );
}

// Prueba de impresión (C1): el mismo ticket por dos métodos, para medirlos con la impresora real. El ticket lo arma main.
function PruebaImpresora() {
  const group = useId();
  const [printers, setPrinters] = useState<readonly PrinterSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  const load = useCallback(() => call('diag.printers').then(
    (list) => {
      setPrinters(list);
      setSelected((prev) => (list.some((p) => p.name === prev) ? prev : (list.length === 1 ? (list[0]?.name ?? null) : null)));
    },
    (err: unknown) => setStatus(errorMessage(err)),
  ), []);
  useEffect(() => { void load(); }, [load]);

  const test = async (method: PrintMethod) => {
    if (selected === null) return;
    setBusy(true);
    setStatus('Enviando…');
    try {
      const { ok, ms, message } = await call('diag.printTest', { method, printer: selected });
      const label = method === 'driver' ? 'Método A' : 'Método C';
      setStatus(`${label}: ${ok ? 'se envió' : 'falló'} en ${(ms / 1000).toFixed(1)} s. ${message}`);
    } catch (err) {
      setStatus(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h3>Prueba de impresora</h3>
      <p>Imprime un ticket y una orden de cocina de prueba. No es una venta. Puede abrir el cajón.</p>
      {printers === null ? <p>Buscando impresoras…</p> : null}
      {printers?.length === 0 ? <p>No hay impresoras instaladas.</p> : null}
      {printers?.length ? (
        <fieldset>
          <legend>Impresora</legend>
          {printers.map((p) => (
            <label key={p.name} className="check">
              <input type="radio" name={group} checked={selected === p.name} disabled={busy} onChange={() => setSelected(p.name)} />
              {p.name}{p.description ? ` (${p.description})` : ''}
            </label>
          ))}
        </fieldset>
      ) : null}
      <div className="actions">
        <button type="button" disabled={busy || selected === null} onClick={() => { void test('driver'); }}>Probar método A (driver)</button>
        <button type="button" disabled={busy || selected === null} onClick={() => { void test('raw'); }}>Probar método C (RAW)</button>
        <button type="button" disabled={busy} onClick={() => { void load(); }}>Actualizar lista</button>
      </div>
      <p role="status">{status}</p>
    </>
  );
}
