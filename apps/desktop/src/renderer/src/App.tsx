import { useEffect, useState, type ReactNode } from 'react';
import { can } from '@pos/core';
import type { AppInfo, CurrentOperator, SetupStatus } from '@pos/contracts';
import { EstadoImpresora } from './lib/EstadoImpresora';
import { roleLabel } from './lib/Field';
import { call, errorMessage, onEvent } from './lib/ipc';
import { CambiarContrasena } from './screens/CambiarContrasena';
import { Configuracion } from './screens/Configuracion';
import { Diagnostico } from './screens/Diagnostico';
import { Login } from './screens/Login';
import { Menu } from './screens/Menu';
import { Respaldos } from './screens/Respaldos';
import { Sucursal } from './screens/Sucursal';
import { Usuarios } from './screens/Usuarios';

// Sucursal de la caja → primer admin → inicio de sesión → cambio de contraseña → inicio. Cada paso sale solo si falta.
// La sesión vive en main: si la ventana se cae y se recarga, `auth.current` la recupera.
// Las pantallas de venta llegan con el rediseño (B2).
export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  /** undefined: todavía no se sabe. */
  const [operator, setOperator] = useState<CurrentOperator | null | undefined>(undefined);
  const [view, setView] = useState<'inicio' | 'usuarios' | 'menu' | 'respaldos'>('inicio');
  const [diag, setDiag] = useState(false);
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

  // Al salir o cambiar de usuario: de vuelta al inicio y sin Diagnóstico (se ajusta al renderizar, sin efecto).
  const operatorId = operator?.id ?? null;
  const [shownFor, setShownFor] = useState(operatorId);
  if (shownFor !== operatorId) {
    setShownFor(operatorId);
    setView('inicio');
    setDiag(false);
  }

  // Ctrl+Shift+D abre o cierra Diagnóstico, solo con `config.admin`. Es una pista: quien decide es main.
  const canDiag = !!operator && !operator.mustChangePassword && can(operator, 'config.admin');
  useEffect(() => {
    if (!canDiag) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && !e.altKey && e.code === 'KeyD') {
        e.preventDefault();
        if (!e.repeat) setDiag((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canDiag]);

  let content: ReactNode;
  if (loadError) content = <p role="alert">{loadError}</p>;
  else if (!setup) content = <p>Cargando…</p>;
  else if (!setup.branch) content = <Sucursal onDone={setSetup} />;
  else if (operator === undefined) content = <p>Cargando…</p>;
  else if (setup.needsFirstAdmin) content = <Configuracion onDone={setSetup} />;
  else if (!operator) content = <Login />;
  else if (operator.mustChangePassword) content = <CambiarContrasena operator={operator} />;
  else if (view === 'usuarios' && can(operator, 'usuarios.admin')) content = <Usuarios operator={operator} onBack={() => setView('inicio')} />;
  else if (view === 'menu' && can(operator, 'catalogo.editar')) content = <Menu onBack={() => setView('inicio')} />;
  else if (view === 'respaldos' && can(operator, 'config.admin')) content = <Respaldos onBack={() => setView('inicio')} />;
  else content = <Inicio operator={operator} branchName={setup.branch.name} onUsuarios={() => setView('usuarios')} onMenu={() => setView('menu')} onRespaldos={() => setView('respaldos')} />;

  return (
    <main>
      <h1>Koko&apos;s POS</h1>
      {info ? <p>Versión {info.version}</p> : null}
      {info?.recoveredFromCrash ? <p role="status">La pantalla se cerró y se recuperó sola.</p> : null}
      {content}
      {diag && canDiag && info ? <Diagnostico canCrash={!info.isPackaged} /> : null}
    </main>
  );
}

function Inicio({ operator, branchName, onUsuarios, onMenu, onRespaldos }: {
  operator: CurrentOperator; branchName: string; onUsuarios: () => void; onMenu: () => void; onRespaldos: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="card">
      <h2>Hola, {operator.name}</h2>
      <p>{roleLabel(operator.role)}</p>
      <p>Sucursal: {branchName}</p>
      <EstadoImpresora />
      <div className="actions">
        {can(operator, 'catalogo.editar') ? <button type="button" onClick={onMenu}>Menú</button> : null}
        {can(operator, 'usuarios.admin') ? <button type="button" onClick={onUsuarios}>Usuarios</button> : null}
        {can(operator, 'config.admin') ? <button type="button" onClick={onRespaldos}>Respaldos</button> : null}
        <button type="button" onClick={() => { call('auth.logout').catch((err: unknown) => setError(errorMessage(err))); }}>Cerrar sesión</button>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </section>
  );
}
