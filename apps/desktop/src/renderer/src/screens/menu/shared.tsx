// Piezas comunes de los formularios del Menú, en HTML simple hasta la B2.
// La ventana no decide nada: main revisa nombres, padres desactivados, especialidades y permisos.

import { useId, useState, type ReactNode } from 'react';
import type { CatalogEntity } from '@pos/contracts';
import { call, errorMessage } from '../../lib/ipc';

/** Centavos → el texto que se edita: «180.00», sin signo para que sea fácil corregirlo. */
export const centsToText = (cents: number): string => (cents / 100).toFixed(2);

export const AMOUNT_ERROR = 'Escribe el importe en pesos, por ejemplo 180 o 1,250.50.';

export function SelectField({ label, value, onChange, options, disabled, placeholder }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  disabled?: boolean;
  placeholder: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        <option value="" disabled>{placeholder}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** Un dato que no se puede cambiar después de crear (la categoría de un grupo, por ejemplo). */
export const ReadOnly = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="field"><span>{label}</span><strong>{children}</strong></div>
);

/**
 * Desactivar va abajo y aparte, nunca junto a Guardar, con confirmación en línea (sin `confirm()`).
 * Si ya está desactivado, ofrece activarlo; main puede pedir antes activar su categoría o su grupo.
 */
export function ActiveSection(props: {
  entity: CatalogEntity;
  id: string;
  name: string;
  active: boolean;
  /** Qué deja de pasar: «Ya no se podrá vender.» */
  consequence: string;
  disabled?: boolean;
  onDone: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setActive = async (active: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await call('catalog.setActive', { entity: props.entity, id: props.id, active });
      props.onDone(active ? `Se activó «${props.name}».` : `Se desactivó «${props.name}».`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <div className="danger-zone">
      {!props.active ? (
        <>
          <p>Desactivado: no aparece al vender.</p>
          <button type="button" disabled={busy || props.disabled} onClick={() => { void setActive(true); }}>Activar</button>
        </>
      ) : confirming ? (
        <div className="actions">
          <span>¿Desactivar «{props.name}»? {props.consequence}</span>
          <button type="button" className="primary" disabled={busy} onClick={() => { void setActive(false); }}>Sí, desactivar</button>
          <button type="button" disabled={busy} onClick={() => setConfirming(false)}>No</button>
        </div>
      ) : (
        <button type="button" disabled={busy || props.disabled} onClick={() => setConfirming(true)}>Desactivar</button>
      )}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </div>
  );
}

/** Guardar y Volver, al pie del formulario. */
export const FormFooter = ({ busy, saveLabel, onCancel }: { busy: boolean; saveLabel: string; onCancel: () => void }) => (
  <div className="actions">
    <button type="submit" className="primary" disabled={busy}>{saveLabel}</button>
    <button type="button" disabled={busy} onClick={onCancel}>Volver</button>
  </div>
);
