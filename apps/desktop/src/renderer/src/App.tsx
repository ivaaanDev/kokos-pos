import { useEffect, useState } from 'react';
import type { AppInfo } from '@pos/contracts';
import { call } from './lib/ipc';
import { Diagnostico } from './screens/Diagnostico';

// Pantalla mínima de la A2. Las pantallas de venta llegan con el rediseño.
export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [diag, setDiag] = useState(false);

  useEffect(() => {
    call('app.info').then(setInfo, () => setInfo(null));
  }, []);

  // Ctrl+Shift+D abre o cierra Diagnóstico.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && !e.altKey && e.code === 'KeyD') {
        e.preventDefault();
        if (!e.repeat) setDiag((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <main>
      <h1>Koko&apos;s POS</h1>
      {info ? <p>Versión {info.version}</p> : null}
      {info?.recoveredFromCrash ? <p role="status">La pantalla se cerró y se recuperó sola.</p> : null}
      {diag && info ? <Diagnostico canCrash={!info.isPackaged} /> : null}
    </main>
  );
}
