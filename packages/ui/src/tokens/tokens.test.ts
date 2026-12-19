import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { contrast } from './contrast';
import { tokens, tokensToCss, type ColorToken, type Theme } from './tokens';

const THEMES: readonly Theme[] = ['dark', 'light'];
const SURFACES: readonly ColorToken[] = ['bg', 'surface', 'surface-raised', 'control', 'control-hover', 'accent-subtle'];
const TEXTS: readonly ColorToken[] = ['text', 'text-muted', 'text-subtle', 'accent-text', 'success', 'danger', 'warning'];

/** `control`: contorno de lo que se toca. `border` no está a propósito (ver la última prueba). */
const CONTROL_OUTLINES: readonly ColorToken[] = ['border-strong'];

test('la fórmula da los valores conocidos de WCAG', () => {
  expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
  expect(contrast('#FFFFFF', '#767676')).toBeCloseTo(4.54, 2);
  // El text-subtle de la B1 sobre control-hover: se quedaba corto y la prueba debe notarlo.
  expect(contrast('#9C9087', '#342A24')).toBeLessThan(4.5);
});

describe.each(THEMES)('contraste en el tema %s', (theme) => {
  const color = tokens.color[theme];
  const pairs = (names: readonly ColorToken[], on: readonly ColorToken[]) => names.flatMap((name) => on.map((surface) => [name, surface] as const));

  test.each(pairs(TEXTS, SURFACES))('texto %s sobre %s ≥ 4.5', (text, surface) => {
    expect(contrast(color[text], color[surface])).toBeGreaterThanOrEqual(4.5);
  });
  test.each(pairs(['on-accent'], ['accent', 'accent-hover']))('texto %s sobre %s ≥ 4.5', (text, surface) => {
    expect(contrast(color[text], color[surface])).toBeGreaterThanOrEqual(4.5);
  });
  test.each(pairs(CONTROL_OUTLINES, SURFACES))('contorno %s sobre %s ≥ 3', (outline, surface) => {
    expect(contrast(color[outline], color[surface])).toBeGreaterThanOrEqual(3);
  });
});

test('tokens.css está al día: si falla, corre `npm run tokens -w @pos/ui`', () => {
  expect(readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')).toBe(tokensToCss());
});

test('el contorno suave solo va en mosaico de producto, renglones de lista, pago agregado, separadores y lo deshabilitado', () => {
  // Excepción aprobada (DISENO.md): ahí el nombre y el precio ya dicen que se toca.
  const css = readFileSync(new URL('../components/components.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => body?.includes('var(--color-border)'))
    .map(([, selector]) => selector?.trim());
  expect(selectors).toEqual([
    '.k-icon-button--outlined[data-disabled]',
    '.k-field__input[data-disabled]',
    '.k-checkbox[data-disabled] .k-checkbox__box',
    '.k-product',
    '.k-product:is([data-hovered], [data-pressed]) .k-product__image',
    '.k-choice[data-disabled]',
    '.k-card',
    '.k-dialog',
    '.k-dialog__footer',
    '.k-added', // la fila no se toca: solo su «×»
    '.k-row',
    '.k-sidebar',
    '.k-statusbar',
  ]);
});
