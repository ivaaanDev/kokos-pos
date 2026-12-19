import { CircleAlert, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import { Icon } from './Icon';

export interface InlineMessageProps {
  /** Aviso solo si conviene revisar algo; error, si no se pudo. */
  readonly kind: 'info' | 'warning' | 'error';
  readonly children: string;
}

const ICONS: Readonly<Record<InlineMessageProps['kind'], LucideIcon>> = { info: Info, warning: TriangleAlert, error: CircleAlert };

/** Dentro de un formulario o diálogo, junto a lo que lo causa. No bloquea ni toma el foco. */
export function InlineMessage({ kind, children }: InlineMessageProps) {
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`k-message k-message--${kind}`}>
      <Icon icon={ICONS[kind]} className="k-message__icon" />
      <p>{children}</p>
    </div>
  );
}
