import { UserRound, type LucideIcon } from 'lucide-react';
import { Button, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { Icon } from './Icon';

export interface UserMenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly onPress: () => void;
}

/** Al pie de la barra lateral: quién está en la caja y lo que puede hacer con su sesión. */
export function UserMenu({ name, items }: { readonly name: string; readonly items: readonly UserMenuItem[] }) {
  return (
    <MenuTrigger>
      <Button className="k-tab" aria-label={`Usuario: ${name}`}>
        <Icon icon={UserRound} />
        <span className="k-tab__name k-truncate">{name}</span>
      </Button>
      <Popover className="k-menu" placement="right bottom" offset={8}>
        <Menu className="k-menu__list" aria-label="Usuario">
          {items.map((item) => (
            <MenuItem key={item.id} id={item.id} textValue={item.label} className="k-menu__item" onAction={item.onPress}>
              <Icon icon={item.icon} />
              <span>{item.label}</span>
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
