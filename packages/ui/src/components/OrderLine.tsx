import { Pencil } from 'lucide-react';
import { Button } from 'react-aria-components';
import { Icon } from './Icon';

export interface OrderLineProps {
  /** El envío va sin cantidad. */
  readonly quantity?: number;
  readonly name: string;
  /** Un renglón de texto por elemento: las especialidades, cada extra, la nota. */
  readonly details?: readonly string[];
  readonly amount: string;
  /** En el monitor no hay puntero: el lápiz se ve siempre. */
  readonly alwaysShowPencil?: boolean;
  /** Abre el producto para editarlo o quitarlo. Sin esto, el renglón no se toca. */
  readonly onPress?: () => void;
}

export function OrderLine({ quantity, name, details = [], amount, alwaysShowPencil = false, onPress }: OrderLineProps) {
  const content = (
    <>
      <span className="k-line__quantity k-num">{quantity}</span>
      <span className="k-stack">
        <span>{name}</span>
        {details.map((detail, index) => <span key={index} className="k-detail k-num">{detail}</span>)}
      </span>
      {onPress && <Icon icon={Pencil} className={alwaysShowPencil ? 'k-line__pencil k-line__pencil--always' : 'k-line__pencil'} />}
      <span className="k-amount">{amount}</span>
    </>
  );
  return onPress ? <Button className="k-line" onPress={onPress}>{content}</Button> : <div className="k-line">{content}</div>;
}
