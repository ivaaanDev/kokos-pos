import type { ReactNode } from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import { Emoji } from './Emoji';

export interface ChipGroupProps {
  /** Qué se filtra: «Categorías». */
  readonly label: string;
  /** El `id` del chip elegido. Si no es ninguno (un monto escrito a mano), no se marca nada. */
  readonly value: string;
  readonly onChange?: (value: string) => void;
  readonly isDisabled?: boolean;
  readonly children: ReactNode;
}

export function ChipGroup({ label, value, onChange, isDisabled = false, children }: ChipGroupProps) {
  return (
    <ToggleButtonGroup
      aria-label={label} className="k-chips" selectionMode="single" disallowEmptySelection isDisabled={isDisabled} selectedKeys={[value]}
      onSelectionChange={(keys) => { for (const key of keys) onChange?.(String(key)); }}
    >
      {children}
    </ToggleButtonGroup>
  );
}

/** Va dentro de `ChipGroup`. */
export function Chip({ id, emoji, children }: { readonly id: string; readonly emoji?: string; readonly children: string }) {
  return (
    <ToggleButton id={id} className="k-choice k-chip">
      {emoji !== undefined && <Emoji small>{emoji}</Emoji>}
      <span>{children}</span>
    </ToggleButton>
  );
}
