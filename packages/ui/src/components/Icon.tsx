import type { LucideIcon } from 'lucide-react';

export interface IconProps {
  readonly icon: LucideIcon;
  /** `small` (16 px) va junto a un texto de detalle. */
  readonly small?: boolean;
  readonly className?: string;
}

/** Ícono de Lucide con trazo de 2 px en los dos tamaños. Es adorno: el texto de al lado dice lo mismo. */
export function Icon({ icon: Glyph, small = false, className }: IconProps) {
  return <Glyph aria-hidden size={small ? 16 : 24} strokeWidth={2} absoluteStrokeWidth className={`k-icon${className ? ` ${className}` : ''}`} />;
}
