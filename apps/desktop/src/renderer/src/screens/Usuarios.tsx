// Usuarios del negocio (solo con `usuarios.admin`). De Mostrador (screens/Usuarios.tsx), sin celular y en HTML simple.
// Aquí no se decide nada: main valida cada acción y cada permiso. Un usuario nunca se borra: se desactiva.

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PERMISSIONS, defaultPersonalPermissions, grantableToPersonal, type Permission, type PermissionGroup, type Role } from '@pos/core';
import type { CurrentOperator, UserSummary } from '@pos/contracts';
import { Field, newPasswordError, roleLabel } from '../lib/Field';
import { call, errorMessage } from '../lib/ipc';

type Editing = { kind: 'nuevo' } | { kind: 'editar'; user: UserSummary } | null;

const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });

/** Casillas agrupadas como en el catálogo. Los permisos solo de admin no aparecen. */
const GROUPS: Array<[PermissionGroup, Permission[]]> = (() => {
  const map = new Map<PermissionGroup, Permission[]>();
  for (const p of grantableToPersonal()) {
    const group = PERMISSIONS[p].group;
    map.set(group, [...(map.get(group) ?? []), p]);
  }
  return [...map];
})();

export function Usuarios({ operator, onBack }: { operator: CurrentOperator; onBack: () => void }) {
  const [users, setUsers] = useState<UserSummary[] | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [passwordFor, setPasswordFor] = useState<UserSummary | null>(null);
  const [deactivating, setDeactivating] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  const reload = useCallback(() => {
    call('users.list').then(setUsers).catch((err: unknown) => setNotice({ text: errorMessage(err), error: true }));
  }, []);
  useEffect(reload, [reload]);

  const act = (work: Promise<unknown>, done: string) => {
    setNotice(null);
    work
      .then(() => setNotice({ text: done }))
      .catch((err: unknown) => setNotice({ text: errorMessage(err), error: true }))
      .finally(reload);
  };

  const closeForms = () => { setEditing(null); setPasswordFor(null); setDeactivating(null); };

  return (
    <section className="card wide">
      <div className="actions">
        <h2>Usuarios</h2>
        <button type="button" onClick={onBack}>Volver</button>
      </div>
      <p>Quién puede usar la caja y qué puede hacer. Un usuario no se borra: se desactiva.</p>
      {notice ? <p className={notice.error ? 'form-error' : 'notice'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p> : null}

      {editing ? (
        <UserForm
          key={editing.kind === 'editar' ? editing.user.id : 'nuevo'}
          editing={editing}
          isSelf={editing.kind === 'editar' && editing.user.id === operator.id}
          onCancel={closeForms}
          onSaved={(name) => { closeForms(); setNotice({ text: `Se guardó a ${name}.` }); reload(); }}
        />
      ) : passwordFor ? (
        <PasswordForm
          user={passwordFor}
          isSelf={passwordFor.id === operator.id}
          onCancel={closeForms}
          onSaved={(text) => { closeForms(); setNotice({ text }); reload(); }}
        />
      ) : (
        <div className="actions">
          <button type="button" className="primary" onClick={() => { closeForms(); setNotice(null); setEditing({ kind: 'nuevo' }); }}>Nuevo usuario</button>
        </div>
      )}

      <ul className="users" aria-label="Usuarios">
        {(users ?? []).map((u) => (
          <li key={u.id} aria-label={u.name} className="user-row">
            <div>
              <strong>{u.name}</strong> · {roleLabel(u.role)}
              {!u.active ? ' · Desactivado' : ''}
              {u.lockedUntil ? ` · Bloqueado hasta las ${timeLabel(u.lockedUntil)}` : ''}
              {u.mustChangePassword ? ' · Contraseña temporal' : ''}
            </div>
            {deactivating === u.id ? (
              <div className="actions">
                <span>¿Desactivar a {u.name}?</span>
                <button
                  type="button"
                  className="primary"
                  onClick={() => { setDeactivating(null); act(call('users.setActive', { id: u.id, active: false }), `${u.name} quedó desactivado.`); }}
                >
                  Sí, desactivar
                </button>
                <button type="button" onClick={() => setDeactivating(null)}>No</button>
              </div>
            ) : (
              <div className="actions">
                <button type="button" onClick={() => { closeForms(); setNotice(null); setEditing({ kind: 'editar', user: u }); }}>Editar</button>
                <button type="button" onClick={() => { closeForms(); setNotice(null); setPasswordFor(u); }}>Contraseña</button>
                {u.lockedUntil ? (
                  <button type="button" onClick={() => act(call('users.unlock', { id: u.id }), `${u.name} ya puede entrar.`)}>Desbloquear</button>
                ) : null}
                {u.id === operator.id ? null : u.active ? (
                  <button type="button" onClick={() => { closeForms(); setDeactivating(u.id); }}>Desactivar</button>
                ) : (
                  <button type="button" onClick={() => act(call('users.setActive', { id: u.id, active: true }), `${u.name} está activo otra vez.`)}>Activar</button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function UserForm(props: {
  editing: NonNullable<Editing>;
  isSelf: boolean;
  onCancel: () => void;
  onSaved: (name: string) => void;
}) {
  const initial = props.editing.kind === 'editar' ? props.editing.user : null;
  const [name, setName] = useState(initial?.name ?? '');
  const [role, setRole] = useState<Role>(initial?.role ?? 'personal');
  const [password, setPassword] = useState('');
  const [permissions, setPermissions] = useState<string[]>(
    initial && initial.role === 'personal' ? [...initial.permissions] : defaultPersonalPermissions(),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordError = newPasswordError(password);

  const toggle = (p: Permission, on: boolean) => setPermissions((list) => (on ? [...list, p] : list.filter((x) => x !== p)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('El nombre es de 2 a 40 letras.');
    if (!initial && (!password || passwordError)) return setError(passwordError ?? 'Escribe una contraseña temporal.');
    setBusy(true);
    setError(null);
    try {
      const sent = role === 'personal' ? { permissions } : {};
      const saved = initial
        ? await call('users.update', { id: initial.id, name, ...(props.isSelf ? {} : { role }), ...sent })
        : await call('users.create', { name, role, password, ...sent });
      props.onSaved(saved.name);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form className="subcard" onSubmit={(e) => { void submit(e); }} noValidate aria-label={initial ? `Editar a ${initial.name}` : 'Nuevo usuario'}>
      <h3>{initial ? `Editar a ${initial.name}` : 'Nuevo usuario'}</h3>
      <Field label="Nombre" value={name} onChange={setName} autoFocus disabled={busy} />
      <fieldset disabled={busy || props.isSelf}>
        <legend>Rol</legend>
        {(['personal', 'admin'] as const).map((r) => (
          <label key={r} className="check">
            <input type="radio" name="rol" checked={role === r} onChange={() => setRole(r)} /> {roleLabel(r)}
          </label>
        ))}
        {props.isSelf ? <p>No puedes cambiar tu propio rol.</p> : null}
      </fieldset>
      {!initial ? (
        <Field label="Contraseña temporal" type="password" value={password} onChange={setPassword} error={passwordError} disabled={busy} />
      ) : null}
      {role === 'admin' ? (
        <p>El administrador tiene todos los permisos.</p>
      ) : (
        <fieldset disabled={busy}>
          <legend>Permisos</legend>
          {GROUPS.map(([group, list]) => (
            <div key={group} className="perm-group">
              <h4>{group}</h4>
              {list.map((p) => (
                <label key={p} className="check">
                  <input type="checkbox" checked={permissions.includes(p)} onChange={(e) => toggle(p, e.target.checked)} /> {PERMISSIONS[p].label}
                </label>
              ))}
            </div>
          ))}
        </fieldset>
      )}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>Guardar</button>
        <button type="button" disabled={busy} onClick={props.onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

function PasswordForm(props: { user: UserSummary; isSelf: boolean; onCancel: () => void; onSaved: (text: string) => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordError = newPasswordError(password);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || passwordError) return setError(passwordError ?? 'Escribe la contraseña.');
    setBusy(true);
    setError(null);
    try {
      await call('users.setPassword', { id: props.user.id, password });
      props.onSaved(props.isSelf ? 'Tu contraseña cambió.' : `${props.user.name} tendrá que cambiarla al entrar.`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form className="subcard" onSubmit={(e) => { void submit(e); }} noValidate aria-label={`Contraseña de ${props.user.name}`}>
      <h3>Contraseña de {props.user.name}</h3>
      {props.isSelf ? null : <p>Es temporal: al entrar tendrá que elegir la suya.</p>}
      <Field label={props.isSelf ? 'Contraseña nueva' : 'Contraseña temporal'} type="password" value={password} onChange={setPassword} error={passwordError} autoFocus disabled={busy} />
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>Guardar contraseña</button>
        <button type="button" disabled={busy} onClick={props.onCancel}>Cancelar</button>
      </div>
    </form>
  );
}
