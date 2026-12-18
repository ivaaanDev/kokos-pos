// Especialidad o extra de un grupo. El grupo no cambia. Una especialidad no lleva precio: se cobra el precio extra
// de cada producto. Un extra sí lleva el suyo (puede ser $0.00).

import { useState, type FormEvent } from 'react';
import { parsePesos } from '@pos/core';
import type { Catalog, ModifierGroupView, ModifierView } from '@pos/contracts';
import { Field } from '../../lib/Field';
import { call, errorMessage } from '../../lib/ipc';
import { ActiveSection, AMOUNT_ERROR, centsToText, FormFooter, ReadOnly } from './shared';

export function ModificadorForm({ catalog, group, initial, onCancel, onDone }: {
  catalog: Catalog;
  group: ModifierGroupView;
  initial: ModifierView | null;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [price, setPrice] = useState(initial ? centsToText(initial.priceCents) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const category = catalog.categories.find((c) => c.id === group.categoryId);
  const priceCents = parsePesos(price);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('El nombre es de 2 a 60 caracteres.');
    if (!group.isSpecialty && priceCents === null) return setError(`Precio extra: ${AMOUNT_ERROR}`);
    setBusy(true);
    setError(null);
    try {
      const saved = await call('catalog.saveModifier', {
        ...(initial ? { id: initial.id } : {}),
        groupId: group.id,
        name,
        ...(group.isSpecialty || priceCents === null ? {} : { priceCents }),
      });
      onDone(`Se guardó «${saved.name}».`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const noun = group.isSpecialty ? 'especialidad' : 'extra';
  const title = initial ? `Editar ${initial.name}` : group.isSpecialty ? 'Nueva especialidad' : 'Nuevo extra';
  return (
    <form className="subcard" onSubmit={(e) => { void submit(e); }} noValidate aria-label={title}>
      <h3>{title}</h3>
      <ReadOnly label="Grupo">{group.name}{category ? ` · ${category.emoji} ${category.name}` : ''}</ReadOnly>
      <Field label="Nombre" value={name} onChange={setName} autoFocus disabled={busy} />
      {group.isSpecialty ? (
        <p className="hint">Se cobra el precio extra del producto.</p>
      ) : (
        <Field label="Precio extra" value={price} onChange={setPrice} inputMode="decimal" disabled={busy}
          error={price !== '' && priceCents === null ? AMOUNT_ERROR : undefined} />
      )}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <FormFooter busy={busy} saveLabel={`Guardar ${noun}`} onCancel={onCancel} />
      {initial ? (
        <ActiveSection entity="modifier" id={initial.id} name={initial.name} active={initial.active}
          consequence="Ya no se podrá elegir." disabled={busy} onDone={onDone} />
      ) : null}
    </form>
  );
}
