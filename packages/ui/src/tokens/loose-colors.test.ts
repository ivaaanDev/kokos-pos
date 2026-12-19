import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

// Ningún color suelto en packages/ui: todos salen de tokens.ts.

const SRC = fileURLToPath(new URL('..', import.meta.url));
const ALLOWED = ['tokens/tokens.ts', 'tokens/tokens.css'];

const NAMED = new Set(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood
cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey
darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey
darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite
gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon
lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue
lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid
mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip
peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna
silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke
yellow yellowgreen`.split(/\s+/));

const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi;
const FUNCTIONS = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(/gi;
/** Una propiedad de color en CSS, en `style={{…}}` o en un SVG, con su valor. */
const PAINTED = /(?:--[\w-]+|[\w-]*(?:color|background|border|outline|shadow|fill|stroke)[\w-]*)\s*[:=]\s*([^;\n]+)/gi;

const tokenNames = new Set([...readFileSync(`${SRC}/tokens/tokens.css`, 'utf8').matchAll(/(--[\w-]+):/g)].map((m) => m[1]));

/** Lo que no debe estar en ese texto. */
function looseColors(source: string): string[] {
  const found = [...source.matchAll(HEX), ...source.matchAll(FUNCTIONS)].map((m) => m[0]);
  for (const [, value = ''] of source.matchAll(PAINTED)) {
    const words = value.replace(/var\([^)]*\)/g, '').match(/(?<![\w-])[a-z]+(?![\w-])/gi) ?? [];
    found.push(...words.filter((word) => NAMED.has(word.toLowerCase())));
  }
  for (const [, name = ''] of source.matchAll(/var\((--[\w-]+)/g)) {
    if (!tokenNames.has(name) && !name.startsWith('--k-')) found.push(name);
  }
  return found;
}

const files = globSync('**/*.{ts,tsx,css,html}', { cwd: SRC })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => !ALLOWED.includes(file) && !/\.test\.tsx?$/.test(file));

test('la búsqueda sí lee los archivos', () => {
  expect(files).toEqual(expect.arrayContaining(['base.css', 'components/components.css', 'components/Button.tsx', 'gallery/Gallery.tsx']));
  expect(tokenNames).toContain('--color-bg');
});

test.each([
  ['color: #fff;', '#fff'],
  ['background: #14100D80;', '#14100D80'],
  ['box-shadow: 0 0 4px rgba(0, 0, 0, 0.5);', 'rgba('],
  ['color: oklch(70% 0.1 50);', 'oklch('],
  ['border: 1px solid red;', 'red'],
  ['<path fill="white" />', 'white'],
  [`style={{ background: 'tomato' }}`, 'tomato'],
  ['color: var(--color-naranja);', '--color-naranja'],
])('nota el color suelto en «%s»', (source, expected) => {
  expect(looseColors(source)).toContain(expected);
});

test('lo permitido no la dispara', () => {
  expect(looseColors('color: var(--color-text); background: transparent; border: 0; fill: currentColor;')).toEqual([]);
});

test.each(files)('%s no tiene colores sueltos', (file) => {
  expect(looseColors(readFileSync(`${SRC}/${file}`, 'utf8'))).toEqual([]);
});
