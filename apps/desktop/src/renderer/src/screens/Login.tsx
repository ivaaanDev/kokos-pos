// Inicio de sesión: se toca el nombre y se escribe la contraseña. De Mostrador (screens/Login.tsx), sin escáner.
// main decide todo (contraseña, bloqueo por intentos, si hay que cambiarla); aquí solo se muestra lo que responde.

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { OperatorSummary } from '@pos/contracts';
import { Field, roleLabel } from '../lib/Field';
import { call, errorMessage } from '../lib/ipc';

export function Login() {
  const [operators, setOperators] = useState<OperatorSummary[] | null>(null);
  const [selected, setSelected] = useState<OperatorSummary | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    call('auth.operators')
      .then((list) => {
        setOperators(list);
        if (list.length === 1) setSelected(list[0] ?? null);
      })
      .catch((err: unknown) => setError(errorMessage(err)));
  }, []);

  // El campo se deshabilita mientras main verifica; al terminar (acierte o no) el foco vuelve a él.
  useEffect(() => {
    if (!busy) field.current?.focus();
  }, [busy, selected]);

  const pick = (op: OperatorSummary | null) => {
    setSelected(op);
    setPassword('');
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || busy || password === '') return;
    setBusy(true);
    setError(null);
    try {
      await call('auth.login', { operatorId: selected.id, password });
      // El evento session.changed cambia de pantalla.
    } catch (err) {
      setError(errorMessage(err));
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>Entrar</h2>
      {!selected ? (
        <>
          <p>¿Quién va a usar la caja?</p>
          <div className="operator-grid">
            {(operators ?? []).map((op) => (
              <button key={op.id} type="button" className="operator" onClick={() => pick(op)}>
                <strong>{op.name}</strong>
                <small>{roleLabel(op.role)}</small>
              </button>
            ))}
          </div>
        </>
      ) : (
        <form onSubmit={(e) => { void submit(e); }} noValidate>
          <p>Hola, {selected.name}. Escribe tu contraseña.</p>
          <Field label="Contraseña" type="password" value={password} onChange={(v) => { setPassword(v); setError(null); }} inputRef={field} disabled={busy} />
          <div className="actions">
            <button type="submit" className="primary" disabled={busy || password === ''}>Entrar</button>
            {(operators?.length ?? 0) > 1 ? <button type="button" disabled={busy} onClick={() => pick(null)}>Cambiar de usuario</button> : null}
          </div>
        </form>
      )}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </section>
  );
}
