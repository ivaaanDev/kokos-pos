// Producto en secciones: Datos, Precio, Especialidades y Envío (DISENO, regla 7).
// Especialidades sale solo si la categoría tiene un grupo de especialidades activo. «Cobra envío» viene apagado.

import { useState, type FormEvent } from 'react';
import { parsePesos, WARN_ZERO_PRICE } from '@pos/core';
import type { Catalog, ProductView } from '@pos/contracts';
import { Field } from '../../lib/Field';
import { call, errorMessage } from '../../lib/ipc';
import { ActiveSection, AMOUNT_ERROR, centsToText, FormFooter, SelectField } from './shared';

export function ProductoForm({ catalog, initial, onCancel, onDone }: {
  catalog: Catalog;
  initial: ProductView | null;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const [price, setPrice] = useState(initial ? centsToText(initial.priceCents) : '');
  const [free, setFree] = useState(String(initial?.freeSpecialties ?? 0));
  const [extra, setExtra] = useState(initial ? centsToText(initial.extraSpecialtyPriceCents) : '0');
  const [chargesDelivery, setChargesDelivery] = useState(initial?.chargesDelivery ?? false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Las activas, más la suya aunque esté desactivada: así se puede editar sin moverlo.
  const categoryOptions = catalog.categories
    .filter((c) => c.active || c.id === initial?.categoryId)
    .map((c) => ({ value: c.id, label: `${c.emoji} ${c.name}${c.active ? '' : ' (desactivada)'}` }));
  const category = catalog.categories.find((c) => c.id === categoryId) ?? null;
  const specialtyGroup = catalog.groups.find((g) => g.categoryId === categoryId && g.isSpecialty && g.active) ?? null;
  const priceCents = parsePesos(price);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('El nombre es de 2 a 60 caracteres.');
    if (!categoryId) return setError('Elige la categoría.');
    if (priceCents === null) return setError(`Precio base: ${AMOUNT_ERROR}`);
    let freeSpecialties = initial?.freeSpecialties ?? 0;
    let extraSpecialtyPriceCents = initial?.extraSpecialtyPriceCents ?? 0;
    if (specialtyGroup) {
      if (!/^\d{1,2}$/u.test(free.trim()) || Number(free) > 10) return setError('Especialidades gratis: de 0 a 10.');
      const extraCents = parsePesos(extra);
      if (extraCents === null) return setError(`Precio de cada extra: ${AMOUNT_ERROR}`);
      freeSpecialties = Number(free);
      extraSpecialtyPriceCents = extraCents;
    }
    setBusy(true);
    setError(null);
    try {
      const { product } = await call('catalog.saveProduct', {
        ...(initial ? { id: initial.id } : {}),
        categoryId, name, priceCents, chargesDelivery, freeSpecialties, extraSpecialtyPriceCents,
      });
      onDone(`Se guardó «${product.name}».`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const title = initial ? `Editar ${initial.name}` : 'Nuevo producto';
  return (
    <form className="subcard" onSubmit={(e) => { void submit(e); }} noValidate aria-label={title}>
      <h3>{title}</h3>

      <fieldset disabled={busy}>
        <legend>Datos</legend>
        <Field label="Nombre" value={name} onChange={setName} autoFocus />
        <SelectField label="Categoría" value={categoryId} onChange={setCategoryId} options={categoryOptions} placeholder="Elige una categoría" />
      </fieldset>

      <fieldset disabled={busy}>
        <legend>Precio</legend>
        <Field label="Precio base" value={price} onChange={setPrice} inputMode="decimal" error={price !== '' && priceCents === null ? AMOUNT_ERROR : undefined} />
        <p className="hint">Sin contar especialidades extra ni otros extras.</p>
        {priceCents === 0 ? <p className="warning" role="status">{WARN_ZERO_PRICE}</p> : null}
      </fieldset>

      {!category ? (
        <p className="hint">Elige la categoría para ver sus opciones.</p>
      ) : specialtyGroup ? (
        <fieldset disabled={busy}>
          <legend>Especialidades</legend>
          <p className="hint">Las primeras son gratis; cada una de más cuesta el precio extra.</p>
          <Field label="Cuántas son gratis" value={free} onChange={setFree} inputMode="numeric" />
          <Field label="Precio de cada extra" value={extra} onChange={setExtra} inputMode="decimal" />
        </fieldset>
      ) : null}

      <fieldset disabled={busy}>
        <legend>Envío</legend>
        <label className="check">
          <input type="checkbox" checked={chargesDelivery} onChange={(e) => setChargesDelivery(e.target.checked)} /> Cobra envío
        </label>
        <p className="hint">Solo cuenta en zonas que cobran por artículo.</p>
      </fieldset>

      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <FormFooter busy={busy} saveLabel="Guardar producto" onCancel={onCancel} />
      {initial ? (
        <ActiveSection entity="product" id={initial.id} name={initial.name} active={initial.active}
          consequence="Ya no se podrá vender." disabled={busy} onDone={onDone} />
      ) : null}
    </form>
  );
}
