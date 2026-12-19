// Con `onBack`, la abrió la persona desde su menú. Sin él, es obligatoria: se muestra cuando el admin puso o restableció la contraseña: mientras no la cambie,
// main solo atiende «cambiar contraseña» y «cerrar sesión». De Mostrador (screens/CambiarContrasena.tsx).

import { useState, type FormEvent } from 'react';
import type { CurrentOperator } from '@pos/contracts';
import { Field, newPasswordError } from '../lib/Field';
import { call, errorMessage } from '../lib/ipc';

export function CambiarContrasena({ operator, onBack, onDone }: { operator: CurrentOperator; onBack?: () => void; onDone?: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const nextError = newPasswordError(next) ?? (next && next === current ? 'Debe ser distinta de la actual.' : undefined);
  const againError = again && again !== next ? 'Las contraseñas no coinciden.' : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!current || !next || nextError || againError || next !== again) {
      setError(nextError ?? againError ?? 'Completa todos los campos.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await call('auth.changePassword', { current, next });
      // Si era obligatoria, el evento session.changed cambia de pantalla.
      onDone?.();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={(e) => { void submit(e); }} noValidate>
      <h2>{onBack ? 'Cambiar contraseña' : 'Elige tu contraseña nueva'}</h2>
      <p>{onBack ? 'Elige una que solo tú sepas.' : `Hola, ${operator.name}. Tu contraseña es temporal. Elige una que solo tú sepas.`}</p>
      <Field label="Contraseña actual" type="password" value={current} onChange={setCurrent} autoFocus disabled={busy} />
      <Field label="Contraseña nueva" type="password" value={next} onChange={setNext} error={nextError} disabled={busy} />
      <Field label="Repite la contraseña nueva" type="password" value={again} onChange={setAgain} error={againError} disabled={busy} />
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>Guardar contraseña</button>
        {onBack ? <button type="button" disabled={busy} onClick={onBack}>Volver</button> : (
          <button type="button" disabled={busy} onClick={() => { call('auth.logout').catch((err: unknown) => setError(errorMessage(err))); }}>
            Cambiar de usuario
          </button>
        )}
      </div>
    </form>
  );
}
