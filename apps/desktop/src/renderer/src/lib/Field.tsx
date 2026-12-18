// Campo de texto en HTML simple, con su etiqueta y su error. Hasta la B2 no hay componentes ni tokens de @pos/ui.

import { useId, type Ref } from 'react';

export function Field({ label, value, onChange, type = 'text', error, autoFocus, disabled, inputRef, inputMode }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'password';
  error?: string | undefined;
  autoFocus?: boolean;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  /** Teclado en pantalla: 'decimal' para importes, 'numeric' para cantidades. */
  inputMode?: 'decimal' | 'numeric';
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        ref={inputRef}
        type={type}
        inputMode={inputMode}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoFocus={autoFocus}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error ? <p id={`${id}-error`} className="field-error">{error}</p> : null}
    </div>
  );
}

/** El mismo mensaje que da main (contrato `Password`), para avisar antes de enviar. */
export const newPasswordError = (value: string): string | undefined => {
  if (value === '') return undefined;
  if (value.length < 8) return 'Mínimo 8 caracteres.';
  if (value.length > 64) return 'Máximo 64 caracteres.';
  if (value.trim() === '') return 'La contraseña no puede ser solo espacios.';
  return undefined;
};

export const roleLabel = (role: 'admin' | 'personal'): string => (role === 'admin' ? 'Administrador' : 'Personal');
