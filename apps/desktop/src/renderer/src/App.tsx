import { useEffect, useState, type ReactNode } from 'react';
import type { AppInfo, CurrentOperator, SetupStatus } from '@pos/contracts';
import { call, errorMessage, onEvent } from './lib/ipc';
import { Marco } from './Marco';
import { CambiarContrasena } from './screens/CambiarContrasena';
import { Configuracion } from './screens/Configuracion';
import { Login } from './screens/Login';
import { Sucursal } from './screens/Sucursal';

const RECOVERED = 'La pantalla se cerró y se recuperó sola.';

// Sucursal de la caja → primer admin → inicio de sesión → cambio de contraseña → Venta. Cada paso sale solo si falta.
// La sesión vive en main: si la ventana se cae y se recarga, `auth.current` la recupera.
export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  /** undefined: todavía no se sabe. */
  const [operator, setOperator] = useState<CurrentOperator | null | undefined>(undefined);
  const [isRecoverySeen, setRecoverySeen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    call('app.info').then(setInfo, () => setInfo(null));
    call('setup.status').then(setSetup, (err: unknown) => setLoadError(errorMessage(err)));
  }, []);

  // Sin sucursal, main no atiende la sesión: se pregunta en cuanto la hay.
  const hasBranch = !!setup?.branch;
  useEffect(() => {
    if (!hasBranch) return;
    call('auth.current').then(
      (op) => setOperator((prev) => (prev === undefined ? op : prev)), // si ya llegó session.changed, gana el evento
      (err: unknown) => setLoadError(errorMessage(err)),
    );
  }, [hasBranch]);

  useEffect(() => onEvent('session.changed', (op) => setOperator(op)), []);

  const recovered = info?.recoveredFromCrash && !isRecoverySeen ? RECOVERED : null;
  if (!loadError && setup?.branch && !setup.needsFirstAdmin && operator && !operator.mustChangePassword) {
    // `key`: cada usuario empieza en Venta, sin avisos ni pantallas del anterior. El pedido en curso sigue en main.
    return (
      <Marco
        key={operator.id} operator={operator} branchName={setup.branch.name} info={info}
        recovered={recovered} onRecoveredSeen={() => setRecoverySeen(true)}
      />
    );
  }

  let content: ReactNode;
  if (loadError) content = <p role="alert">{loadError}</p>;
  else if (!setup) content = <p>Cargando…</p>;
  else if (!setup.branch) content = <Sucursal onDone={setSetup} />;
  else if (operator === undefined) content = <p>Cargando…</p>;
  else if (setup.needsFirstAdmin) content = <Configuracion onDone={setSetup} />;
  else if (!operator) content = <Login />;
  else content = <CambiarContrasena operator={operator} />;

  return (
    <main>
      <h1>Koko&apos;s POS</h1>
      {info ? <p>Versión {info.version}</p> : null}
      {recovered ? <p role="status">{recovered}</p> : null}
      {content}
    </main>
  );
}
