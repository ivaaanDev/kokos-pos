import { Minus, Plus } from 'lucide-react';
import { IconButton } from './Button';

export interface QuantityProps {
  readonly value: number;
  readonly onChange?: (value: number) => void;
  /** Con 0, quien lo usa pide confirmar que se quita el renglón. */
  readonly min?: number;
  readonly max?: number;
  readonly label?: string;
}

export function Quantity({ value, onChange, min = 1, max = Infinity, label = 'Cantidad' }: QuantityProps) {
  return (
    <div role="group" aria-label={label} className="k-quantity">
      <IconButton outlined icon={Minus} label="Quitar uno" isDisabled={value <= min} onPress={() => onChange?.(value - 1)} />
      <span aria-live="polite" className="k-quantity__value k-num">{value}</span>
      <IconButton outlined icon={Plus} label="Agregar uno" isDisabled={value >= max} onPress={() => onChange?.(value + 1)} />
    </div>
  );
}
