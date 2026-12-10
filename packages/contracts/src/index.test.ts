import { expect, test } from 'vitest';
import { APP_NAME } from './index';

test('resuelve @pos/core', () => {
  expect(APP_NAME).toBe("Koko's POS");
});
