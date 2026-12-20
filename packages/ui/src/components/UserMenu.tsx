import { UserRound } from 'lucide-react';
import { Button, MenuTrigger } from 'react-aria-components';
import { Icon } from './Icon';
import { MenuPopover, type MenuAction } from './Menu';

export type UserMenuItem = MenuAction;

/** Al pie de la barra lateral: quién está en la caja y lo que puede hacer con su sesión. */
export function UserMenu({ name, items }: { readonly name: string; readonly items: readonly UserMenuItem[] }) {
  return (
    <MenuTrigger>
      <Button className="k-tab" aria-label={`Usuario: ${name}`}>
        <Icon icon={UserRound} />
        <span className="k-tab__name k-truncate">{name}</span>
      </Button>
      <MenuPopover label="Usuario" items={items} placement="right bottom" />
    </MenuTrigger>
  );
}
