import { ArrowLeftRight, Banknote, CreditCard, type LucideIcon } from 'lucide-react';
import { RadioButton, RadioField, RadioGroup } from 'react-aria-components';
import { Icon } from './Icon';

/** Los mismos nombres que `PAYMENT_METHODS` de @pos/core. */
export type PaymentMethodId = 'cash' | 'card' | 'transfer';

const METHODS: readonly { readonly id: PaymentMethodId; readonly label: string; readonly icon: LucideIcon }[] = [
  { id: 'cash', label: 'Efectivo', icon: Banknote },
  { id: 'card', label: 'Tarjeta', icon: CreditCard },
  { id: 'transfer', label: 'Transferencia', icon: ArrowLeftRight },
];

export interface PaymentMethodProps {
  readonly value: PaymentMethodId;
  readonly onChange?: (value: PaymentMethodId) => void;
  readonly isDisabled?: boolean;
}

/** Los métodos no tienen color propio: el elegido lleva el acento. */
export function PaymentMethod({ value, onChange, isDisabled = false }: PaymentMethodProps) {
  return (
    <RadioGroup
      aria-label="Método de pago" orientation="horizontal" className="k-payment" value={value} isDisabled={isDisabled}
      onChange={(next) => onChange?.(next as PaymentMethodId)}
    >
      {METHODS.map((method) => (
        <RadioField key={method.id} value={method.id} className="k-payment__field">
          <RadioButton className="k-choice k-payment__option">
            <Icon icon={method.icon} />
            <span>{method.label}</span>
          </RadioButton>
        </RadioField>
      ))}
    </RadioGroup>
  );
}
