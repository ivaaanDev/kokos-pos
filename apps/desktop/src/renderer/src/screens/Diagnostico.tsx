// Diagnóstico: pruebas manuales de los problemas de la v2. Hazlas en Windows: el problema del foco solo existe ahí.
// El diálogo nativo también está en la app instalada; la caída de la ventana, solo en desarrollo.

import { useId, useRef, useState } from 'react';
import { call } from '../lib/ipc';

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
