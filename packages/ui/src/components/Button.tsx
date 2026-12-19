import { LoaderCircle, type LucideIcon } from 'lucide-react';
import { Button as AriaButton, type ButtonProps as AriaButtonProps } from 'react-aria-components';
import { Icon } from './Icon';

export interface ButtonProps extends Omit<AriaButtonProps, 'children' | 'className' | 'style' | 'isPending'> {
  /** Primario: uno por pantalla. Peligro: lejos de Editar. Fantasma: volver y cerrar. */
  readonly variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  readonly icon?: LucideIcon;
  readonly children: string;
  /** Con texto («Cobrando…»), el botón se bloquea y lo muestra: un segundo toque no hace nada. */
  readonly pendingLabel?: string | undefined;
}

export function Button({ variant = 'secondary', icon, children, pendingLabel, ...props }: ButtonProps) {
  const isPending = pendingLabel !== undefined;
  return (
    <AriaButton {...props} isPending={isPending} className={`k-button k-button--${variant}`}>
      {isPending ? <Icon icon={LoaderCircle} className="k-spin" /> : icon && <Icon icon={icon} />}
      <span>{pendingLabel ?? children}</span>
    </AriaButton>
  );
}

export interface IconButtonProps extends Omit<AriaButtonProps, 'children' | 'className' | 'style' | 'aria-label'> {
  readonly icon: LucideIcon;
  /** Lo que dice el lector de pantalla: aquí no hay texto a la vista. */
  readonly label: string;
  readonly outlined?: boolean;
}

/** Solo para cerrar, buscar, menú y los «− +» de la cantidad. Lo demás lleva texto. */
export function IconButton({ icon, label, outlined = false, ...props }: IconButtonProps) {
  return (
    <AriaButton {...props} aria-label={label} className={outlined ? 'k-icon-button k-icon-button--outlined' : 'k-icon-button'}>
      <Icon icon={icon} />
    </AriaButton>
  );
}
