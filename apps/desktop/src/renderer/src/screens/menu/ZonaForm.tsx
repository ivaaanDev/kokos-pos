// Zona de envío de esta sucursal: nombre, costo y cómo se cobra. La sucursal la pone main.

import { useState, type FormEvent } from 'react';
import { DELIVERY_MODES, parsePesos, type DeliveryMode } from '@pos/core';
import type { DeliveryZoneView } from '@pos/contracts';
import { Field } from '../../lib/Field';
import { call, errorMessage } from '../../lib/ipc';
import { ActiveSection, AMOUNT_ERROR, centsToText, FormFooter } from './shared';

export const chargeModeLabel = (mode: DeliveryMode): string => (mode === 'per_trip' ? 'Por viaje' : 'Por artículo');

export function ZonaForm({ initial, onCancel, onDone }: {
  initial: DeliveryZoneView | null;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [cost, setCost] = useState(initial ? centsToText(initial.costCents) : '');
  const [chargeMode, setChargeMode] = useState<DeliveryMode>(initial?.chargeMode ?? 'per_trip');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const costCents = parsePesos(cost);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('El nombre es de 2 a 60 caracteres.');
    if (costCents === null) return setError(`Costo: ${AMOUNT_ERROR}`);
    setBusy(true);
    setError(null);
    try {
      const saved = await call('catalog.saveZone', { ...(initial ? { id: initial.id } : {}), name, costCents, chargeMode });
      onDone(`Se guardó «${saved.name}».`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const title = initial ? `Editar ${initial.name}` : 'Nueva zona';
  return (
    <form className="subcard" onSubmit={(e) => { void submit(e); }} noValidate aria-label={title}>
      <h3>{title}</h3>
      <Field label="Nombre" value={name} onChange={setName} autoFocus disabled={busy} />
      <Field label="Costo" value={cost} onChange={setCost} inputMode="decimal" disabled={busy}
        error={cost !== '' && costCents === null ? AMOUNT_ERROR : undefined} />
      <fieldset disabled={busy}>
        <legend>Cómo se cobra</legend>
        {DELIVERY_MODES.map((mode) => (
          <label key={mode} className="check">
            <input type="radio" name="cobro" checked={chargeMode === mode} onChange={() => setChargeMode(mode)} /> {chargeModeLabel(mode)}
          </label>
        ))}
        <p className="hint">Por viaje: una vez por pedido. Por artículo: por cada producto que cobra envío.</p>
      </fieldset>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <FormFooter busy={busy} saveLabel="Guardar zona" onCancel={onCancel} />
      {initial ? (
        <ActiveSection entity="zone" id={initial.id} name={initial.name} active={initial.active}
          consequence="Ya no se podrá elegir para un domicilio." disabled={busy} onDone={onDone} />
      ) : null}
    </form>
  );
}
