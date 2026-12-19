import type { ReactNode } from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import { Emoji } from './Emoji';

export interface ChipGroupProps {
  /** Qué se filtra: «Categorías». */
  readonly label: string;
  /** El `id` del chip elegido. Siempre hay uno. */
  readonly value: string;
  readonly onChange?: (value: string) => void;
  readonly children: ReactNode;
}

export function ChipGroup({ label, value, onChange, children }: ChipGroupProps) {
  return (
    <ToggleButtonGroup
      aria-label={label} className="k-chips" selectionMode="single" disallowEmptySelection selectedKeys={[value]}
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
