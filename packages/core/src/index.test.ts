import { expect, test } from 'vitest';
import { APP_NAME } from './index';

test('el nombre de la app', () => {
  expect(APP_NAME).toBe("Koko's POS");
});
