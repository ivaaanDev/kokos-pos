// Categoría: nombre y un emoji de la rejilla de 24 (Figma, «Caja / Menú / Categoría / formulario»).

import { useState, type FormEvent } from 'react';
import { FOOD_EMOJI, type FoodEmoji } from '@pos/core';
import type { CategoryView } from '@pos/contracts';
import { Field } from '../../lib/Field';
import { call, errorMessage } from '../../lib/ipc';
import { ActiveSection, FormFooter } from './shared';

const isFoodEmoji = (value: string): value is FoodEmoji => (FOOD_EMOJI as readonly string[]).includes(value);

export function CategoriaForm({ initial, onCancel, onDone }: {
  initial: CategoryView | null;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [emoji, setEmoji] = useState<FoodEmoji | null>(initial && isFoodEmoji(initial.emoji) ? initial.emoji : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('El nombre es de 2 a 60 caracteres.');
    if (!emoji) return setError('Elige un emoji.');
    setBusy(true);
    setError(null);
    try {
      const saved = await call('catalog.saveCategory', { ...(initial ? { id: initial.id } : {}), name, emoji });
      onDone(`Se guardó «${saved.name}».`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const title = initial ? `Editar ${initial.name}` : 'Nueva categoría';
  return (
    <form className="subcard" onSubmit={(e) => { void submit(e); }} noValidate aria-label={title}>
      <h3>{title}</h3>
      <Field label="Nombre" value={name} onChange={setName} autoFocus disabled={busy} />
      <fieldset disabled={busy}>
        <legend>Emoji</legend>
        <div className="emoji-grid">
          {FOOD_EMOJI.map((e) => (
            <button key={e} type="button" className="emoji" aria-pressed={emoji === e} onClick={() => setEmoji(e)}>{e}</button>
          ))}
        </div>
        <p className="hint">Se ve en los productos sin foto.</p>
      </fieldset>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <FormFooter busy={busy} saveLabel="Guardar categoría" onCancel={onCancel} />
      {initial ? (
        <ActiveSection entity="category" id={initial.id} name={initial.name} active={initial.active}
          consequence="Sus productos ya no se podrán vender." disabled={busy} onDone={onDone} />
      ) : null}
    </form>
  );
}
