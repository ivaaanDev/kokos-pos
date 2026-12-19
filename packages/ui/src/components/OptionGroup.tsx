import { Check } from 'lucide-react';
import { Label, RadioButton, RadioField, RadioGroup } from 'react-aria-components';
import { Icon } from './Icon';

export interface Option {
  readonly id: string;
  readonly name: string;
  readonly detail?: string;
}

export interface OptionGroupProps {
  /** Siempre a la vista: «Entrega». */
  readonly label: string;
  /** El `id` elegido, o null si aún no se elige. */
  readonly value: string | null;
  readonly options: readonly Option[];
  readonly onChange?: (value: string) => void;
  readonly error?: string | undefined;
}

/** Uno entre varios, con el mismo mosaico que los modificadores. */
export function OptionGroup({ label, value, options, onChange, error }: OptionGroupProps) {
  return (
    <RadioGroup className="k-options" value={value} isInvalid={error !== undefined} onChange={(next) => onChange?.(next)}>
      <Label className="k-field__label">{label}</Label>
      <div className="k-options__list">
        {options.map((option) => (
          <RadioField key={option.id} value={option.id} className="k-options__field">
            <RadioButton className="k-choice k-modifier">
              <span className="k-stack">
                <span>{option.name}</span>
                {option.detail !== undefined && <span className="k-modifier__detail k-num">{option.detail}</span>}
              </span>
              <Icon icon={Check} className="k-modifier__check" />
            </RadioButton>
          </RadioField>
        ))}
      </div>
      {error !== undefined && <span role="alert" className="k-field__error">{error}</span>}
    </RadioGroup>
  );
}
