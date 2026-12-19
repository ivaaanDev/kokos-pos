import { ArrowLeftRight, Banknote, CreditCard, type LucideIcon } from 'lucide-react';
import { Label, RadioButton, RadioField, RadioGroup } from 'react-aria-components';
import { Icon } from './Icon';

/** Los mismos nombres que `PAYMENT_METHODS` de @pos/core. */
export type PaymentMethodId = 'cash' | 'card' | 'transfer';

interface MethodOption { readonly id: PaymentMethodId; readonly label: string; readonly icon: LucideIcon }

const METHODS: readonly MethodOption[] = [
  { id: 'cash', label: 'Efectivo', icon: Banknote },
  { id: 'card', label: 'Tarjeta', icon: CreditCard },
  { id: 'transfer', label: 'Transferencia', icon: ArrowLeftRight },
];

/** El nombre y el ícono de un método, los mismos en todas partes. */
export const paymentMethodOption = (id: PaymentMethodId): MethodOption => METHODS.find((method) => method.id === id)!;

export interface PaymentMethodProps {
  readonly value: PaymentMethodId;
  readonly onChange?: (value: PaymentMethodId) => void;
  readonly isDisabled?: boolean;
}

/** Los métodos no tienen color propio: el elegido lleva el acento. */
export function PaymentMethod({ value, onChange, isDisabled = false }: PaymentMethodProps) {
  return (
    <RadioGroup
      orientation="horizontal" className="k-options" value={value} isDisabled={isDisabled}
      onChange={(next) => onChange?.(next as PaymentMethodId)}
    >
      <Label className="k-field__label">Método de pago</Label>
      <div className="k-payment">
        {METHODS.map((method) => (
          <RadioField key={method.id} value={method.id} className="k-payment__field">
            <RadioButton className="k-choice k-payment__option">
              <Icon icon={method.icon} />
              <span>{method.label}</span>
            </RadioButton>
          </RadioField>
        ))}
      </div>
    </RadioGroup>
  );
}
