// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { NoticeRegion, useNotices, type NoticeInput } from './Notice';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup() {
  let show: (notice: NoticeInput) => number = () => { throw new Error('Sin montar'); };
  function Host() {
    const { notices, show: showNotice, dismiss } = useNotices();
    show = showNotice;
    return <><input aria-label="Buscar" /><NoticeRegion notices={notices} onDismiss={dismiss} /></>;
  }
  render(<Host />);
  const input = screen.getByRole('textbox');
  input.focus();
  return { input, show: (notice: NoticeInput) => { act(() => { show(notice); }); } };
}
const wait = (ms: number): void => { act(() => { vi.advanceTimersByTime(ms); }); };
const undo = { label: 'Deshacer', onPress: vi.fn() };

test('sale en una región role=status que ya existía, y no toma el foco', () => {
  const { input, show } = setup();
  const region = screen.getByRole('status');
  expect(region.childElementCount).toBe(0);
  for (const kind of ['success', 'warning', 'error'] as const) show({ kind, text: `Aviso ${kind}`, action: undo });
  expect(region.textContent).toContain('Aviso error');
  expect(document.activeElement).toBe(input);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('éxito sin «Deshacer» dura 5 s', () => {
  const { input, show } = setup();
  show({ kind: 'success', text: 'Pedido 24 cobrado' });
  wait(4_999);
  expect(screen.queryByText('Pedido 24 cobrado')).not.toBeNull();
  wait(1);
  expect(screen.queryByText('Pedido 24 cobrado')).toBeNull();
  expect(document.activeElement).toBe(input);
});

test('éxito con «Deshacer» dura 8 s', () => {
  const { show } = setup();
  show({ kind: 'success', text: 'Encargo 12 entregado', action: undo });
  wait(7_999);
  expect(screen.queryByText('Encargo 12 entregado')).not.toBeNull();
  wait(1);
  expect(screen.queryByText('Encargo 12 entregado')).toBeNull();
});

test('un aviso nuevo no alarga ni acorta el anterior', () => {
  const { show } = setup();
  show({ kind: 'success', text: 'Primero' });
  wait(3_000);
  show({ kind: 'success', text: 'Segundo' });
  wait(2_000);
  expect(screen.queryByText('Primero')).toBeNull();
  expect(screen.queryByText('Segundo')).not.toBeNull();
});

test('aviso y error se quedan hasta cerrarlos, aunque traigan acción', () => {
  const { show } = setup();
  show({ kind: 'warning', text: 'Impresora desconectada' });
  show({ kind: 'error', text: 'No se guardó', action: undo });
  wait(60_000);
  expect(screen.queryByText('Impresora desconectada')).not.toBeNull();
  expect(screen.queryByText('No se guardó')).not.toBeNull();
});

test('con el puntero encima no se va; al salir cuenta de nuevo', () => {
  const { show } = setup();
  show({ kind: 'success', text: 'Encargo 12 entregado', action: undo });
  const notice = screen.getByText('Encargo 12 entregado').parentElement;
  if (!notice) throw new Error('Sin aviso');
  fireEvent.pointerEnter(notice);
  wait(20_000);
  expect(screen.queryByText('Encargo 12 entregado')).not.toBeNull();
  fireEvent.pointerLeave(notice);
  wait(8_000);
  expect(screen.queryByText('Encargo 12 entregado')).toBeNull();
});

test.each([['Deshacer', 1], ['Cerrar aviso', 0]] as const)('al tocar «%s» se cierra y el foco regresa a donde estaba', (name, undone) => {
  undo.onPress.mockClear();
  const { input, show } = setup();
  show({ kind: 'success', text: 'Encargo 12 entregado', action: undo });
  const button = screen.getByRole('button', { name });
  act(() => { button.focus(); });
  fireEvent.click(button);
  expect(undo.onPress).toHaveBeenCalledTimes(undone);
  expect(screen.queryByText('Encargo 12 entregado')).toBeNull();
  expect(document.activeElement).toBe(input);
});
