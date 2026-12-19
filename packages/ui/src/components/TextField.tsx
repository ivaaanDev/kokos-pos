import { CircleAlert } from 'lucide-react';
import {
  TextField as AriaTextField, FieldError, Input, Label, Text,
  type TextFieldProps as AriaTextFieldProps,
} from 'react-aria-components';
import { Icon } from './Icon';

export interface TextFieldProps extends Omit<AriaTextFieldProps, 'children' | 'className' | 'style' | 'isInvalid' | 'validate' | 'validationBehavior'> {
  /** Siempre a la vista, arriba del campo. */
  readonly label: string;
  /** Un ejemplo, nunca la etiqueta. */
  readonly placeholder?: string;
  readonly hint?: string;
  /** Dice cómo corregirlo. Mientras haya error, ocupa el lugar de la pista. */
  readonly error?: string | undefined;
}

export function TextField({ label, placeholder, hint, error, ...props }: TextFieldProps) {
  const isInvalid = error !== undefined;
  return (
    <AriaTextField {...props} isInvalid={isInvalid} validationBehavior="aria" className="k-field">
      <Label className="k-field__label">{label}</Label>
      <Input className="k-field__input" placeholder={placeholder} />
      {hint !== undefined && !isInvalid && <Text slot="description" className="k-field__hint">{hint}</Text>}
      <FieldError className="k-field__error">
        <Icon icon={CircleAlert} small />
        <span>{error}</span>
      </FieldError>
    </AriaTextField>
  );
}
