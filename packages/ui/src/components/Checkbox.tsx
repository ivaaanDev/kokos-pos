import { Check } from 'lucide-react';
import { CheckboxButton, CheckboxField, type CheckboxFieldProps } from 'react-aria-components';
import { Icon } from './Icon';

export interface CheckboxProps extends Omit<CheckboxFieldProps, 'children' | 'className' | 'style' | 'isIndeterminate'> {
  readonly children: string;
}

/** El cuadro y su etiqueta son una sola área de 48 px. Solo para opciones sueltas: los modificadores son mosaicos. */
export function Checkbox({ children, ...props }: CheckboxProps) {
  return (
    <CheckboxField {...props} className="k-checkbox-field">
      <CheckboxButton className="k-checkbox">
        {({ isSelected }) => (
          <>
            <span className="k-checkbox__box">{isSelected && <Icon icon={Check} small />}</span>
            <span>{children}</span>
          </>
        )}
      </CheckboxButton>
    </CheckboxField>
  );
}
