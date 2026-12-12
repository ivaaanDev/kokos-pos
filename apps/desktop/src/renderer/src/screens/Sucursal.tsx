// La caja no tiene sucursal: se pide antes que nada, tenga o no usuarios. No depende de que sea «la primera vez»:
// en la F3 y la G4 esta misma pantalla dejará elegir una de las sucursales que bajan de la nube.

import { useState, type FormEvent } from 'react';
import type { SetupStatus } from '@pos/contracts';
import { Field } from '../lib/Field';
import { call, errorMessage } from '../lib/ipc';

export function Sucursal({ onDone }: { onDone: (status: SetupStatus) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const length = name.trim().length;
    if (length < 2 || length > 40) return setError('El nombre de la sucursal es de 2 a 40 caracteres.');
    setBusy(true);
    setError(null);
    try {
      onDone(await call('setup.createBranch', { name }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={(e) => { void submit(e); }} noValidate>
      <h2>¿De qué sucursal es esta caja?</h2>
      <p>Lo que se haga en esta caja queda a nombre de esta sucursal. Revísalo bien: se elige una sola vez.</p>
      <Field label="Nombre de la sucursal" value={name} onChange={setName} autoFocus disabled={busy} />
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <button type="submit" className="primary" disabled={busy}>Guardar sucursal</button>
    </form>
  );
}
