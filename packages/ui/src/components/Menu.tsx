import { ChevronDown, type LucideIcon } from 'lucide-react';
import { Button, Menu, MenuItem, MenuTrigger, Popover, type PopoverProps } from 'react-aria-components';
import { Icon } from './Icon';

export interface MenuAction {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly onPress: () => void;
}

/** La lista que se abre desde un botón. Va dentro de `MenuTrigger`. La comparten `UserMenu` y `MenuButton`. */
export function MenuPopover({ label, items, placement }: {
  readonly label: string;
  readonly items: readonly MenuAction[];
  readonly placement: NonNullable<PopoverProps['placement']>;
}) {
  return (
    <Popover className="k-menu" placement={placement} offset={8}>
      <Menu className="k-menu__list" aria-label={label}>
        {items.map((item) => (
          <MenuItem key={item.id} id={item.id} textValue={item.label} className="k-menu__item" onAction={item.onPress}>
            <Icon icon={item.icon} />
            <span>{item.label}</span>
          </MenuItem>
        ))}
      </Menu>
    </Popover>
  );
}

export interface MenuButtonProps {
  /** El texto del botón y el nombre del menú: «Imprimir». */
  readonly children: string;
  readonly items: readonly MenuAction[];
  readonly isDisabled?: boolean;
}

/** Un botón secundario que abre varias acciones del mismo tipo. */
export function MenuButton({ children, items, isDisabled = false }: MenuButtonProps) {
  return (
    <MenuTrigger>
      <Button className="k-button k-button--secondary" isDisabled={isDisabled}>
        <span>{children}</span>
        <Icon icon={ChevronDown} />
      </Button>
      <MenuPopover label={children} items={items} placement="top end" />
    </MenuTrigger>
  );
}
