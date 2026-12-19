import { Pencil, UserRound } from 'lucide-react';
import { Button } from 'react-aria-components';
import { Icon } from './Icon';

export interface OrderInfoProps {
  /** Cliente o mesa. */
  readonly name: string;
  /** Entrega, zona y, en un encargo, su fecha: «Domicilio, Centro». */
  readonly detail: string;
  readonly onPress?: () => void;
}

/** Para quién es el pedido y cómo se entrega. Toda la tarjeta abre «Datos del pedido». */
export function OrderInfo({ name, detail, onPress }: OrderInfoProps) {
  return (
    <Button className="k-choice k-info" onPress={onPress}>
      <Icon icon={UserRound} className="k-info__icon" />
      <span className="k-stack">
        <span className="k-info__name k-truncate">{name}</span>
        <span className="k-detail k-num">{detail}</span>
      </span>
      <Icon icon={Pencil} className="k-info__icon" />
    </Button>
  );
}
