import { Ban, CircleCheck, Clock, PackageCheck, Wallet, type LucideIcon } from 'lucide-react';
import { Icon } from './Icon';

export type Status = 'unpaid' | 'partial' | 'paid' | 'delivered' | 'cancelled';

const STATUSES: Readonly<Record<Status, { readonly label: string; readonly icon: LucideIcon }>> = {
  unpaid: { label: 'Por cobrar', icon: Clock },
  partial: { label: 'Con anticipo', icon: Wallet },
  paid: { label: 'Pagado', icon: CircleCheck },
  delivered: { label: 'Entregado', icon: PackageCheck },
  cancelled: { label: 'Cancelado', icon: Ban },
};

/** Ícono, texto y color: nunca solo color. No se toca, por eso no lleva contorno. */
export function StatusLabel({ status }: { readonly status: Status }) {
  const { label, icon } = STATUSES[status];
  return (
    <span className={`k-status k-status--${status}`}>
      <Icon icon={icon} small />
      <span>{label}</span>
    </span>
  );
}
