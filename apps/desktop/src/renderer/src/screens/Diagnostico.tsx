// Diagnóstico: pruebas manuales de los problemas de la v2. Hazlas en Windows: el problema del foco solo existe ahí.
// El diálogo nativo y la impresora también están en la app instalada; la caída de la ventana, solo en desarrollo.

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { PrinterSummary } from '@pos/contracts';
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

      <Impresora />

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

// La impresora de esta caja: se elige y se prueba aquí. El pedido de ejemplo lo arma main y no se guarda.
function Impresora() {
  const group = useId();
  const [printers, setPrinters] = useState<readonly PrinterSummary[] | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  const load = useCallback(() => Promise.all([call('printer.list'), call('printer.status')]).then(
    ([list, { printer }]) => {
      setPrinters(list);
      setSaved(printer);
      setSelected((prev) => prev ?? printer ?? (list.length === 1 ? (list[0]?.name ?? null) : null));
    },
    (err: unknown) => setStatus(errorMessage(err)),
  ), []);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (selected === null) return;
    setSaving(true);
    try {
      setSaved((await call('printer.select', { printer: selected })).printer);
      setStatus('Impresora guardada.');
    } catch (err) {
      setStatus(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  // Sin deshabilitar el botón: con la impresora apagada se mandan varios para ver cómo esperan su turno.
  const sample = async () => {
    setStatus('Enviando…');
    const started = performance.now();
    try {
      const { message } = await call('diag.printSample');
      setStatus(`${message} (${((performance.now() - started) / 1000).toFixed(1)} s)`);
    } catch (err) {
      setStatus(errorMessage(err));
    }
  };

  const flags = async () => {
    setStatus('Leyendo…');
    try {
      setStatus((await call('diag.printerFlags')).text);
    } catch (err) {
      setStatus(errorMessage(err));
    }
  };

  const missing = saved !== null && printers !== null && !printers.some((p) => p.name === saved);
  return (
    <>
      <h3>Impresora de esta caja</h3>
      {printers === null ? <p>Buscando impresoras…</p> : null}
      {printers?.length === 0 ? <p>No hay impresoras instaladas.</p> : null}
      {missing ? <p>La impresora guardada, {saved}, ya no está instalada.</p> : null}
      {printers?.length ? (
        <fieldset>
          <legend>Impresora</legend>
          {printers.map((p) => (
            <label key={p.name} className="check">
              <input type="radio" name={group} checked={selected === p.name} disabled={saving} onChange={() => setSelected(p.name)} />
              {p.name}{p.description ? ` (${p.description})` : ''}{p.name === saved ? ' · en uso' : ''}
            </label>
          ))}
        </fieldset>
      ) : null}
      <div className="actions">
        <button type="button" disabled={saving || selected === null || selected === saved} onClick={() => { void save(); }}>Guardar impresora</button>
        <button type="button" disabled={saving} onClick={() => { void load(); }}>Actualizar lista</button>
      </div>
      <p>El pedido de ejemplo imprime un ticket y una orden de cocina, y abre el cajón. No es una venta.</p>
      <div className="actions">
        <button type="button" disabled={saved === null} onClick={() => { void sample(); }}>Imprimir pedido de ejemplo</button>
        <button type="button" disabled={saved === null} onClick={() => { void flags(); }}>Leer estado</button>
      </div>
      <p role="status">{status}</p>
    </>
  );
}
