import { expect, test } from 'vitest';
import { UI_PACKAGE } from './index';

test('el paquete de interfaz carga', () => {
  expect(UI_PACKAGE).toBe('@pos/ui');
});
