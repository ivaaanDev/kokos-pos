import { describe, expect, it } from 'vitest';
import { DELIVERY_MODES, FOOD_EMOJI, isSellable } from './index';

describe('emoji de categoría', () => {
  it('son 24, sin repetir', () => {
    expect(FOOD_EMOJI).toHaveLength(24);
    expect(new Set(FOOD_EMOJI).size).toBe(24);
  });

  it('cada uno es un solo code point (sin variantes ni uniones)', () => {
    for (const emoji of FOOD_EMOJI) {
      expect([...emoji], emoji).toHaveLength(1);
      expect(/\p{Extended_Pictographic}/u.test(emoji), emoji).toBe(true);
    }
  });
});

describe('isSellable', () => {
  it('pide el producto y su categoría activos', () => {
    expect(isSellable({ active: true }, { active: true })).toBe(true);
    expect(isSellable({ active: false }, { active: true })).toBe(false);
    expect(isSellable({ active: true }, { active: false })).toBe(false);
  });
});

it('el envío se cobra por viaje o por artículo', () => {
  expect(DELIVERY_MODES).toEqual(['per_trip', 'per_item']);
});
