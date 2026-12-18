// Grupo de modificadores. La categoría y «Es de especialidades» solo se eligen al crearlo.
// Una categoría tiene, como máximo, un grupo de especialidades: si ya lo tiene, la casilla sale deshabilitada.

import { useState, type FormEvent } from 'react';
import type { Catalog, ModifierGroupView } from '@pos/contracts';
import { Field } from '../../lib/Field';
import { call, errorMessage } from '../../lib/ipc';
import { ActiveSection, FormFooter, ReadOnly, SelectField } from './shared';

export function GrupoForm({ catalog, initial, onCancel, onDone }: {
  catalog: Catalog;
  initial: ModifierGroupView | null;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const [isSpecialty, setIsSpecialty] = useState(initial?.isSpecialty ?? false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const category = catalog.categories.find((c) => c.id === categoryId) ?? null;
  // Cuenta también un grupo de especialidades desactivado, como main.
  const hasSpecialty = !initial && catalog.groups.some((g) => g.categoryId === categoryId && g.isSpecialty);
  const specialty = isSpecialty && !hasSpecialty;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('El nombre es de 2 a 60 caracteres.');
    if (!categoryId) return setError('Elige la categoría.');
    setBusy(true);
    setError(null);
    try {
      const saved = await call('catalog.saveGroup', { ...(initial ? { id: initial.id } : {}), categoryId, name, isSpecialty: specialty });
      onDone(`Se guardó «${saved.name}».`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const title = initial ? `Editar ${initial.name}` : 'Nuevo grupo';
  return (
    <form className="subcard" onSubmit={(e) => { void submit(e); }} noValidate aria-label={title}>
      <h3>{title}</h3>
      <Field label="Nombre" value={name} onChange={setName} autoFocus disabled={busy} />
      {initial ? (
        <>
          <ReadOnly label="Categoría">{category ? `${category.emoji} ${category.name}` : '—'}</ReadOnly>
          <ReadOnly label="Tipo">{initial.isSpecialty ? 'Especialidades' : 'Extras'}</ReadOnly>
          <p className="hint">La categoría y el tipo no cambian después de crear el grupo.</p>
        </>
      ) : (
        <>
          <SelectField label="Categoría" value={categoryId} onChange={setCategoryId} disabled={busy} placeholder="Elige una categoría"
            options={catalog.categories.filter((c) => c.active).map((c) => ({ value: c.id, label: `${c.emoji} ${c.name}` }))} />
          <label className="check">
            <input type="checkbox" checked={specialty} disabled={busy || hasSpecialty} onChange={(e) => setIsSpecialty(e.target.checked)} /> Es de especialidades
          </label>
          {hasSpecialty && category ? (
            <p className="hint">{category.name} ya tiene un grupo de especialidades.</p>
          ) : (
            <p className="hint">Sus opciones no llevan precio: se cobra el precio extra de cada producto.</p>
          )}
        </>
      )}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <FormFooter busy={busy} saveLabel="Guardar grupo" onCancel={onCancel} />
      {initial ? (
        <ActiveSection entity="group" id={initial.id} name={initial.name} active={initial.active}
          consequence="Sus opciones ya no se podrán elegir." disabled={busy} onDone={onDone} />
      ) : null}
    </form>
  );
}
