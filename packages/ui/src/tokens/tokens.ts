// Tokens de Koko's: la única fuente de colores, tipografía y medidas. `tokens.css` sale de aquí con
// `npm run tokens -w @pos/ui`; nunca se edita a mano. Qué significa cada uno y por qué: docs/DISENO.md.
// Los nombres son los de las variables de Figma.

/** Oscuro es la caja y claro el monitor. Se elige con `data-theme` en <html>. */
export type Theme = 'dark' | 'light';

const dark = {
  bg: '#14100D',
  surface: '#1F1915',
  'surface-raised': '#2A221D',
  control: '#2A221D',
  'control-hover': '#342A24',
  border: '#3A302A',
  'border-strong': '#857669',
  text: '#F5EFE9',
  'text-muted': '#B8ADA3',
  'text-subtle': '#A0948A',
  accent: '#E8743B',
  'accent-hover': '#F08954',
  'on-accent': '#1A0F08',
  'accent-text': '#E8743B',
  'accent-subtle': '#3D2418',
  success: '#4CB782',
  danger: '#F26A5F',
  warning: '#E5B53A',
  scrim: 'rgb(0 0 0 / 65%)',
} as const;

export type ColorToken = keyof typeof dark;

const light: Readonly<Record<ColorToken, string>> = {
  bg: '#FAF7F4',
  surface: '#FFFFFF',
  'surface-raised': '#F1EBE5',
  control: '#FFFFFF',
  'control-hover': '#F1EBE5',
  border: '#E2D9D1',
  'border-strong': '#877A70',
  text: '#1A1411',
  'text-muted': '#6B6058',
  'text-subtle': '#70655C',
  accent: '#E8743B',
  'accent-hover': '#F08954',
  'on-accent': '#1A0F08',
  'accent-text': '#B83C0A',
  'accent-subtle': '#FDEBDF',
  success: '#1B7046',
  danger: '#B91C1C',
  warning: '#855600',
  scrim: 'rgb(26 20 17 / 60%)',
};

export const tokens = {
  color: { dark, light } satisfies Record<Theme, Readonly<Record<ColorToken, string>>>,
  /** Tamaño y renglón en px; `tracking` en em. El peso semibold de texto y detalle lo pone cada componente. */
  text: {
    title: { size: 28, line: 36, weight: 600, tracking: -0.01 },
    section: { size: 20, line: 28, weight: 600, tracking: 0 },
    body: { size: 16, line: 24, weight: 400, tracking: 0 },
    detail: { size: 13, line: 16, weight: 400, tracking: 0 },
    'total-register': { size: 40, line: 48, weight: 700, tracking: -0.01 },
    'total-monitor': { size: 32, line: 40, weight: 700, tracking: -0.01 },
  },
  weight: { regular: 400, semibold: 600, bold: 700 },
  space: { 8: 8, 16: 16, 24: 24, 32: 32, 48: 48 },
  radius: { control: 8, checkbox: 4 },
  size: { control: 48, 'tile-min': 56, 'tile-product': 88, icon: 24, 'icon-small': 16 },
  font: {
    family: `'Inter', 'Segoe UI', system-ui, sans-serif, var(--font-emoji)`,
    emoji: `'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji'`,
  },
} as const;

const block = (selector: string, lines: readonly string[]): string => `${selector} {\n${lines.map((l) => `  ${l}\n`).join('')}}\n`;
const px = (group: string, values: Readonly<Record<string, number>>): string[] =>
  Object.entries(values).map(([name, value]) => `--${group}-${name}: ${value}px;`);
const colors = (theme: Theme): string[] => [
  `color-scheme: ${theme};`,
  ...Object.entries(tokens.color[theme]).map(([name, value]) => `--color-${name}: ${value};`),
];

/** El contenido de `tokens.css`. Sin `data-theme`, oscuro. */
export function tokensToCss(): string {
  const shared = [
    ...px('space', tokens.space),
    ...px('radius', tokens.radius),
    ...px('size', tokens.size),
    ...Object.entries(tokens.weight).map(([name, value]) => `--weight-${name}: ${value};`),
    ...Object.entries(tokens.text).flatMap(([name, t]) => [
      `--text-${name}: ${t.weight} ${t.size}px/${t.line}px var(--font-family);`,
      `--tracking-${name}: ${t.tracking}em;`,
    ]),
    `--font-emoji: ${tokens.font.emoji};`,
    `--font-family: ${tokens.font.family};`,
  ];
  return [
    '/* Generado desde tokens.ts con `npm run tokens -w @pos/ui`. No se edita a mano. */\n',
    block(':root', shared),
    block(`:root,\n[data-theme='dark']`, colors('dark')),
    block(`[data-theme='light']`, colors('light')),
  ].join('\n');
}
