import { expect, test } from 'vitest';
import { workspaceInfo } from './index';

test('resuelve los paquetes compartidos', () => {
  expect(workspaceInfo).toEqual({ name: "Koko's POS", core: "Koko's POS", ui: '@pos/ui' });
});
