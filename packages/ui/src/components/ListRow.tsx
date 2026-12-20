import { ChevronRight, TriangleAlert, type LucideIcon } from 'lucide-react';
import { Button } from 'react-aria-components';
import { Emoji } from './Emoji';
import { Icon } from './Icon';
import { StatusLabel, type Status } from './StatusLabel';

export interface OrderRowProps {
  /** Cómo se entrega: comer aquí, pasa a recoger o domicilio. */
  readonly icon: LucideIcon;
  readonly name: string;
  readonly detail: string;
  readonly status: Status;
  readonly amount: string;
  /** Qué es el importe: «Resta» o «Total». */
  readonly amountLabel: string;
  /** Un encargo de hoy que falta mandar a cocina. */
  readonly needsKitchen?: boolean;
  /** Es el que se ve en el detalle de al lado. */
  readonly isSelected?: boolean;
  readonly onPress?: () => void;
}

/** Un renglón de «Comandas y encargos». */
export function OrderRow({ icon, name, detail, status, amount, amountLabel, needsKitchen = false, isSelected = false, onPress }: OrderRowProps) {
  return (
    <Button className="k-row k-row--order" aria-current={isSelected ? 'true' : undefined} onPress={onPress}>
      <Icon icon={icon} className="k-row__icon" />
      <span className="k-stack">
        <span className="k-row__name">{name}</span>
        <span className="k-detail k-num k-truncate">{detail}</span>
      </span>
      {needsKitchen && <span className="k-row__kitchen"><Icon icon={TriangleAlert} small />Mandar a cocina</span>}
      <span className="k-row__status"><StatusLabel status={status} /></span>
      <span className="k-row__balance">
        <span className="k-amount">{amount}</span>
        <span className="k-detail">{amountLabel}</span>
      </span>
    </Button>
  );
}

export interface CatalogRowProps {
  readonly name: string;
  readonly detail: string;
  readonly emoji?: string;
  readonly value?: string;
  /** Se ve apagado, pero se abre: ahí dentro se vuelve a activar. */
  readonly isInactive?: boolean;
  readonly onPress?: () => void;
}

/** Un renglón del Menú (catálogo). Todo el renglón abre la ficha. */
export function CatalogRow({ name, detail, emoji, value, isInactive = false, onPress }: CatalogRowProps) {
  return (
    <Button className={isInactive ? 'k-row k-row--inactive' : 'k-row'} onPress={onPress}>
      {emoji !== undefined && <Emoji small>{emoji}</Emoji>}
      <span className="k-stack">
        <span className="k-row__name">{name}</span>
        <span className="k-detail k-truncate">{detail}</span>
      </span>
      {isInactive && <span className="k-row__inactive">Desactivado</span>}
      {value !== undefined && <span className="k-amount">{value}</span>}
      <Icon icon={ChevronRight} className="k-row__icon" />
    </Button>
  );
}
