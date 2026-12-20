// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LogOut, Users, Utensils } from 'lucide-react';
import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  AddedPayment, Button, CatalogRow, Checkbox, Chip, ChipGroup, Dialog, InlineMessage, MenuButton, ModifierTile, NavTab, NoticeRegion, OptionGroup, OrderInfo, OrderLine, OrderRow,
  PaymentMethod, ProductTile, Quantity, SearchField, Sidebar, StatusBar, StatusLabel, TextField, UserMenu,
} from '../index';

afterEach(cleanup);

describe('Button', () => {
  test('al cobrar, el segundo toque no hace nada', () => {
    const onCharge = vi.fn();
    function Charge() {
      const [isCharging, setCharging] = useState(false);
      return (
        <Button variant="primary" pendingLabel={isCharging ? 'Cobrando…' : undefined} onPress={() => { setCharging(true); onCharge(); }}>
          Cobrar $410.00
        </Button>
      );
    }
    render(<Charge />);
    const button = screen.getByRole('button', { name: 'Cobrar $410.00' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onCharge).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe('Cobrando…');
  });

  test('deshabilitado no responde', () => {
    const onPress = vi.fn();
    render(<Button isDisabled onPress={onPress}>Guardar</Button>);
    fireEvent.click(screen.getByRole('button'));
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('TextField', () => {
  test('selectOnFocus: al entrar queda todo seleccionado, para escribir encima', async () => {
    render(<><TextField label="Pagó con" defaultValue="$410.00" selectOnFocus autoFocus /><TextField label="Nota" defaultValue="timbre" /></>);
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Pagó con' });
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 7]);
    const note = screen.getByRole<HTMLInputElement>('textbox', { name: 'Nota' });
    fireEvent.focus(note);
    expect(note.selectionStart).toBe(note.selectionEnd);
  });

  test('la etiqueta nombra el campo y la pista lo describe', () => {
    render(<TextField label="Nombre de la sucursal" hint="Como la conoce la gente." />);
    const input = screen.getByRole('textbox', { name: 'Nombre de la sucursal' });
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Como la conoce la gente.');
  });

  test('el error ocupa el lugar de la pista y marca el campo', () => {
    render(<TextField label="Nombre" hint="Como la conoce la gente." error="Usa de 2 a 40 caracteres." />);
    const input = screen.getByRole('textbox');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByText('Como la conoce la gente.')).toBeNull();
    const described = (input.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent);
    expect(described).toContain('Usa de 2 a 40 caracteres.');
  });
});

test('Checkbox: tocar la etiqueta la marca', () => {
  const onChange = vi.fn();
  render(<Checkbox onChange={onChange}>Imprimir ticket</Checkbox>);
  const label = screen.getByText('Imprimir ticket');
  // React Aria distingue un toque real de un clic sin puntero: hay que mandar el puntero completo.
  const pointer = { pointerType: 'touch', pointerId: 1, button: 0, detail: 1, width: 20, height: 20, pressure: 0.5 };
  fireEvent.pointerDown(label, pointer);
  fireEvent.pointerUp(label, pointer);
  fireEvent.click(label, pointer);
  expect(onChange).toHaveBeenCalledWith(true);
});

test('ProductTile: foto propia o emoji, y todo el mosaico se toca', () => {
  const onPress = vi.fn();
  const { container, rerender } = render(<ProductTile name="Pizza Grande" price="$220.00" emoji="🍕" onPress={onPress} />);
  expect(container.querySelector('img')).toBeNull();
  fireEvent.click(screen.getByText('$220.00'));
  expect(onPress).toHaveBeenCalledTimes(1);
  rerender(<ProductTile name="Pizza Grande" price="$220.00" emoji="🍕" photoUrl="foto.webp" />);
  expect(container.querySelector('img')?.getAttribute('src')).toBe('foto.webp');
  expect(screen.queryByText('🍕')).toBeNull();
});

test('ModifierTile: avisa si está elegido y deshabilitado no cambia', () => {
  const onChange = vi.fn();
  const { rerender } = render(<ModifierTile name="Hawaiana" detail="Gratis" isSelected onChange={onChange} />);
  const tile = screen.getByRole('button');
  expect(tile.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(tile);
  expect(onChange).toHaveBeenCalledWith(false);
  rerender(<ModifierTile name="Champiñones" detail="No disponible" isSelected={false} isDisabled onChange={onChange} />);
  fireEvent.click(screen.getByRole('button'));
  expect(onChange).toHaveBeenCalledTimes(1);
});

test('PaymentMethod: uno a la vez', () => {
  const onChange = vi.fn();
  render(<PaymentMethod value="cash" onChange={onChange} />);
  expect(screen.getByRole('radiogroup', { name: 'Método de pago' })).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Efectivo' }).checked).toBe(true);
  fireEvent.click(screen.getByRole('radio', { name: 'Transferencia' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('transfer');
});

test('AddedPayment: dice qué pago quita, y deshabilitado no lo quita', () => {
  const onRemove = vi.fn();
  const { rerender } = render(<AddedPayment method="cash" amount="$200.00" detail="Pagó con $500.00 · cambio $300.00" onRemove={onRemove} />);
  const name = 'Quitar pago: Efectivo $200.00';
  fireEvent.click(screen.getByRole('button', { name }));
  expect(onRemove).toHaveBeenCalledOnce();
  rerender(<AddedPayment method="cash" amount="$200.00" isDisabled onRemove={onRemove} />);
  fireEvent.click(screen.getByRole('button', { name }));
  expect(onRemove).toHaveBeenCalledOnce();
});

test('InlineMessage: el error interrumpe; el aviso, no', () => {
  render(<><InlineMessage kind="error">El total cambió.</InlineMessage><InlineMessage kind="warning">Menos del mínimo.</InlineMessage></>);
  expect(screen.getByRole('alert').textContent).toBe('El total cambió.');
  expect(screen.getByRole('status').textContent).toBe('Menos del mínimo.');
});

test('ChipGroup: sin ninguno elegido no marca nada, y deshabilitado no cambia', () => {
  const onChange = vi.fn();
  render(<ChipGroup label="Montos rápidos" value="" isDisabled onChange={onChange}><Chip id="exacto">Exacto</Chip></ChipGroup>);
  const chip = screen.getByRole('radio', { name: 'Exacto' });
  expect(chip.getAttribute('aria-checked')).toBe('false');
  fireEvent.click(chip);
  expect(onChange).not.toHaveBeenCalled();
});

test('ChipGroup: siempre hay uno elegido', () => {
  const onChange = vi.fn();
  render(<ChipGroup label="Categorías" value="todas" onChange={onChange}><Chip id="todas">Todas</Chip><Chip id="pizzas" emoji="🍕">Pizzas</Chip></ChipGroup>);
  expect(screen.getByRole('radio', { name: 'Todas' }).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(screen.getByRole('radio', { name: 'Pizzas' }));
  expect(onChange).toHaveBeenLastCalledWith('pizzas');
  onChange.mockClear();
  fireEvent.click(screen.getByRole('radio', { name: 'Todas' }));
  expect(onChange).not.toHaveBeenCalledWith('pizzas');
});

test('Quantity: suma, resta y respeta el mínimo', () => {
  const onChange = vi.fn();
  const { rerender } = render(<Quantity value={2} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Agregar uno' }));
  fireEvent.click(screen.getByRole('button', { name: 'Quitar uno' }));
  expect(onChange.mock.calls).toEqual([[3], [1]]);
  rerender(<Quantity value={1} onChange={onChange} />);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Quitar uno' }).disabled).toBe(true);
  rerender(<Quantity value={1} min={0} onChange={onChange} />);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Quitar uno' }).disabled).toBe(false);
});

describe('Dialog', () => {
  function Host() {
    const [isOpen, setOpen] = useState(false);
    return (
      <>
        <Button onPress={() => setOpen(true)}>Abrir</Button>
        <Dialog title="Cambiar cliente" isOpen={isOpen} onClose={() => setOpen(false)}><TextField label="Nombre" /></Dialog>
      </>
    );
  }
  const open = (): HTMLElement => {
    render(<Host />);
    const trigger = screen.getByRole('button', { name: 'Abrir' });
    trigger.focus();
    fireEvent.click(trigger);
    return trigger;
  };

  test('toma el foco al abrirse; Escape lo cierra y el foco regresa al botón', async () => {
    const trigger = open();
    const dialog = screen.getByRole('dialog', { name: 'Cambiar cliente' });
    await vi.waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  test('la «×» lo cierra y tocar afuera no', () => {
    open();
    const scrim = document.querySelector('.k-scrim');
    if (!scrim) throw new Error('No hay velo');
    fireEvent.pointerDown(scrim);
    fireEvent.pointerUp(scrim);
    fireEvent.click(scrim);
    expect(screen.queryByRole('dialog')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

test('StatusLabel: cada estado lleva texto e ícono, no solo color', () => {
  const { container } = render(<><StatusLabel status="unpaid" /><StatusLabel status="partial" /><StatusLabel status="paid" /><StatusLabel status="delivered" /><StatusLabel status="cancelled" /></>);
  expect([...container.children].map((el) => el.textContent)).toEqual(['Por cobrar', 'Con anticipo', 'Pagado', 'Entregado', 'Cancelado']);
  expect(container.querySelectorAll('svg')).toHaveLength(5);
});

test('OrderLine: el renglón se toca completo; el envío va sin cantidad y sin lápiz', () => {
  const onPress = vi.fn();
  const { container } = render(<><OrderLine quantity={2} name="Pizza Grande" details={['Hawaiana']} amount="$500.00" onPress={onPress} /><OrderLine name="Envío" amount="$25.00" /></>);
  fireEvent.click(screen.getByText('Hawaiana'));
  expect(onPress).toHaveBeenCalledTimes(1);
  const shipping = container.lastElementChild;
  expect(shipping?.tagName).toBe('DIV');
  expect(shipping?.textContent).toBe('Envío$25.00');
  expect(shipping?.querySelector('svg')).toBeNull();
});

test('OrderRow y CatalogRow: elegido, «Mandar a cocina» y desactivado que sí se abre', () => {
  const onPress = vi.fn();
  render(
    <>
      <OrderRow icon={Utensils} name="Mesa 3" detail="Pedido 21" status="unpaid" amount="$385.00" amountLabel="Resta" isSelected needsKitchen />
      <CatalogRow name="Pizza Grande" detail="Pizzas" isInactive onPress={onPress} />
    </>,
  );
  const order = screen.getByRole('button', { name: /Mesa 3/ });
  expect(order.getAttribute('aria-current')).toBe('true');
  expect(order.textContent).toContain('Mandar a cocina');
  fireEvent.click(screen.getByText('Desactivado'));
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('NavTab y StatusBar dicen en texto lo que muestran con color', () => {
  const { rerender } = render(<NavTab icon={Utensils} isActive>Venta</NavTab>);
  expect(screen.getByRole('button', { name: 'Venta' }).getAttribute('aria-current')).toBe('page');
  rerender(<StatusBar branch="Centro" printer="disconnected" clock="2:35 p. m." />);
  expect(screen.getByText('Impresora desconectada')).toBeTruthy();
  rerender(<StatusBar branch="Centro" printer="ready" clock="2:35 p. m." />);
  expect(screen.getByText('Impresora conectada')).toBeTruthy();
  rerender(<StatusBar branch="Centro" printer="unconfigured" clock="2:35 p. m." />);
  expect(screen.getByText('Impresora sin elegir')).toBeTruthy();
  rerender(<StatusBar branch="Centro" printer="checking" clock="2:35 p. m." />);
  expect(screen.getByText('Revisando la impresora…')).toBeTruthy();
  rerender(<StatusBar branch="Centro" printer="disconnected" printerDetail="Apagada o desconectada" clock="2:35 p. m." />);
  expect(screen.getByText('Impresora desconectada · Apagada o desconectada')).toBeTruthy();
});

test('SearchField: filtra al escribir; la «×» y Escape lo borran', () => {
  function Host() {
    const [value, setValue] = useState('');
    return <><SearchField label="Buscar producto" value={value} onChange={setValue} /><output>{value}</output></>;
  }
  const { container } = render(<Host />);
  const input = screen.getByRole('searchbox', { name: 'Buscar producto' });
  expect(screen.queryByRole('button', { name: 'Borrar búsqueda' })).toBeNull();
  fireEvent.change(input, { target: { value: 'piz' } });
  expect(container.querySelector('output')?.textContent).toBe('piz');
  fireEvent.click(screen.getByRole('button', { name: 'Borrar búsqueda' }));
  expect(container.querySelector('output')?.textContent).toBe('');
  fireEvent.change(input, { target: { value: 'ref' } });
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(container.querySelector('output')?.textContent).toBe('');
});

test('OptionGroup: empieza sin nada elegido, elige uno y enseña su error', () => {
  const onChange = vi.fn();
  const options = [{ id: 'centro', name: 'Centro', detail: '$25.00 por viaje' }, { id: 'norte', name: 'Norte' }];
  const { rerender } = render(<OptionGroup label="Zona" value={null} options={options} onChange={onChange} error="Elige la zona." />);
  expect(screen.getByRole('radiogroup', { name: 'Zona' })).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toBe('Elige la zona.');
  expect(screen.getAllByRole<HTMLInputElement>('radio').some((radio) => radio.checked)).toBe(false);
  fireEvent.click(screen.getByRole('radio', { name: /Norte/ }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('norte');
  rerender(<OptionGroup label="Zona" value="norte" options={options} onChange={onChange} />);
  expect(screen.getByRole<HTMLInputElement>('radio', { name: /Norte/ }).checked).toBe(true);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('OrderInfo: toda la tarjeta se toca', () => {
  const onPress = vi.fn();
  render(<OrderInfo name="Mesa 3" detail="Comer aquí" onPress={onPress} />);
  fireEvent.click(screen.getByText('Comer aquí'));
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('Sidebar: el logo dice el nombre y las pestañas van en la navegación', () => {
  render(<Sidebar logoUrl="logo.svg" logoLabel="Koko's Pizza" footer={<span>Ana</span>}><NavTab icon={Utensils}>Venta</NavTab></Sidebar>);
  expect(screen.getByRole('img', { name: "Koko's Pizza" }).getAttribute('src')).toBe('logo.svg');
  expect(screen.getByRole('navigation', { name: 'Pantallas' }).textContent).toBe('Venta');
  expect(screen.getByText('Ana')).toBeTruthy();
});

test('UserMenu: se abre con el nombre, hace lo que se toca y se cierra', () => {
  const logout = vi.fn();
  render(<UserMenu name="Ana" items={[{ id: 'cambiar', label: 'Cambiar usuario', icon: Users, onPress: vi.fn() }, { id: 'salir', label: 'Cerrar sesión', icon: LogOut, onPress: logout }]} />);
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Usuario: Ana' }));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Cambiar usuario', 'Cerrar sesión']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Cerrar sesión' }));
  expect(logout).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('menu')).toBeNull();
});

test('MenuButton: abre sus acciones, hace la que se toca y se cierra', () => {
  const print = vi.fn();
  render(<MenuButton items={[{ id: 'cuenta', label: 'Imprimir cuenta', icon: Users, onPress: print }, { id: 'cocina', label: 'Reimprimir cocina', icon: LogOut, onPress: vi.fn() }]}>Imprimir</MenuButton>);
  fireEvent.click(screen.getByRole('button', { name: 'Imprimir' }));
  expect(screen.getByRole('menu', { name: 'Imprimir' })).toBeTruthy();
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Imprimir cuenta', 'Reimprimir cocina']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Imprimir cuenta' }));
  expect(print).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('menu')).toBeNull();
});

test('un aviso fijo lleva título y acción, pero no se cierra a mano', () => {
  const cancel = vi.fn();
  render(<NoticeRegion
    onDismiss={vi.fn()}
    notices={[{ id: -1, kind: 'error', title: 'La impresora no respondió', text: 'No ha salido: Pedido 1 (cocina).', isPinned: true, action: { label: 'Cancelar impresión', onPress: cancel } }]}
  />);
  expect(screen.getByText('La impresora no respondió')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cerrar aviso' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar impresión' }));
  expect(cancel).toHaveBeenCalledTimes(1);
});
