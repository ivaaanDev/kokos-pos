import { X } from 'lucide-react';
import { IconButton } from './Button';
import { Icon } from './Icon';
import { paymentMethodOption, type PaymentMethodId } from './PaymentMethod';

export interface AddedPaymentProps {
  readonly method: PaymentMethodId;
  /** «$200.00» */
  readonly amount: string;
  /** «Pagó con $500.00 · cambio $300.00» */
  readonly detail?: string | undefined;
  readonly isDisabled?: boolean;
  readonly onRemove?: () => void;
}

/** Un pago ya capturado dentro del cobro. Se puede quitar mientras no se toque «Cobrar». */
export function AddedPayment({ method, amount, detail, isDisabled = false, onRemove }: AddedPaymentProps) {
  const { label, icon } = paymentMethodOption(method);
  return (
    <div className="k-added">
      <Icon icon={icon} className="k-added__icon" />
      <span className="k-stack">
        <span>{label}</span>
        {detail !== undefined && <span className="k-detail k-num">{detail}</span>}
      </span>
      <span className="k-amount">{amount}</span>
      <IconButton icon={X} label={`Quitar pago: ${label} ${amount}`} isDisabled={isDisabled} onPress={() => onRemove?.()} />
    </div>
  );
}
