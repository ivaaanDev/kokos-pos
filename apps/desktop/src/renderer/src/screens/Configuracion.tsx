// Configuración inicial: la caja no tiene usuarios y se crea el primer administrador.
// De Mostrador (screens/Setup.tsx), reducido: la sucursal va antes (Sucursal.tsx) y la nube llega en la F.

import { useState, type FormEvent } from 'react';
import type { SetupStatus } from '@pos/contracts';
import { Field, newPasswordError } from '../lib/Field';
import { call, errorMessage } from '../lib/ipc';

export function Configuracion({ onDone }: { onDone: (status: SetupStatus) => void }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const passwordError = newPasswordError(password);
  const againError = again && again !== password ? 'Las contraseñas no coinciden.' : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('Escribe tu nombre (2 letras o más).');
    if (!password || passwordError) return setError(passwordError ?? 'Escribe una contraseña.');
    if (again !== password) return setError('Las contraseñas no coinciden.');
    setBusy(true);
    setError(null);
    try {
      onDone(await call('setup.createFirstAdmin', { name, password }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={(e) => { void submit(e); }} noValidate>
      <h2>Crea el primer administrador</h2>
      <p>Es la primera vez que se abre esta caja. El administrador puede todo y da de alta a los demás.</p>
      <Field label="Tu nombre" value={name} onChange={setName} autoFocus disabled={busy} />
      <Field label="Contraseña" type="password" value={password} onChange={setPassword} error={passwordError} disabled={busy} />
      <Field label="Repite la contraseña" type="password" value={again} onChange={setAgain} error={againError} disabled={busy} />
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <button type="submit" className="primary" disabled={busy}>Crear administrador</button>
    </form>
  );
}
