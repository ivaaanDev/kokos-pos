import type { LucideIcon } from 'lucide-react';
import { Button } from 'react-aria-components';
import { Icon } from './Icon';

export interface NavTabProps {
  readonly icon: LucideIcon;
  readonly children: string;
  readonly isActive?: boolean;
  readonly onPress?: () => void;
}

/** Va dentro de un `<nav>`. Solo salen las que permite el usuario. */
export function NavTab({ icon, children, isActive = false, onPress }: NavTabProps) {
  return (
    <Button className="k-tab" aria-current={isActive ? 'page' : undefined} onPress={onPress}>
      <Icon icon={icon} />
      <span>{children}</span>
    </Button>
  );
}
