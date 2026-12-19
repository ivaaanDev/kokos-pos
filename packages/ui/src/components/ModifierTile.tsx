import { Check } from 'lucide-react';
import { ToggleButton } from 'react-aria-components';
import { Icon } from './Icon';

export interface ModifierTileProps {
  readonly name: string;
  /** Lo que costará elegirlo ahora: «Gratis», «+$30.00» o «No disponible». */
  readonly detail?: string;
  readonly isSelected: boolean;
  readonly onChange?: (isSelected: boolean) => void;
  readonly isDisabled?: boolean;
}

/** Elegido se nota por tres cosas: borde, fondo y palomita. */
export function ModifierTile({ name, detail, isSelected, onChange, isDisabled = false }: ModifierTileProps) {
  return (
    <ToggleButton className="k-choice k-modifier" isSelected={isSelected} onChange={onChange} isDisabled={isDisabled}>
      <span className="k-stack">
        <span>{name}</span>
        {detail !== undefined && <span className="k-modifier__detail k-num">{detail}</span>}
      </span>
      <Icon icon={Check} className="k-modifier__check" />
    </ToggleButton>
  );
}
