// ESC/POS para una térmica de 80 mm, sin Electron ni Node más allá de Buffer. Los renglones salen de buildReceipt
// (services/receipt.ts) y print-job.ts arma con ellos el trabajo completo.
// Los códigos de acentos, cajón y corte son los que la v2 ya manda a la impresora de la pizzería.

/** Letra normal: 576 puntos / 12. */
export const COLUMNS = 48;
/** Letra de doble ancho. */
export const COLUMNS_DOUBLE = 24;

export type TicketLine =
  | { readonly text: string; readonly center?: boolean; readonly bold?: boolean; readonly double?: boolean }
  /** Texto a la izquierda e importe a la derecha. El texto baja de renglón; el importe nunca se corta. */
  | { readonly left: string; readonly right: string; readonly bold?: boolean; readonly double?: boolean }
  | { readonly separator: true };

/** Un renglón físico del papel: ya cabe en su ancho. */
export interface Row {
  readonly text: string;
  readonly bold: boolean;
  readonly double: boolean;
}

/** Parte un texto por palabras. Una palabra más larga que el renglón se parte; ninguna se pierde. */
export function wrapText(text: string, width: number): string[] {
  const rows: string[] = [];
  let row = '';
  for (let word of text.normalize('NFC').split(/\s+/u).filter(Boolean)) {
    if (row && row.length + 1 + word.length <= width) {
      row += ` ${word}`;
      continue;
    }
    if (row) rows.push(row);
    while (word.length > width) {
      rows.push(word.slice(0, width));
      word = word.slice(width);
    }
    row = word;
  }
  if (row || rows.length === 0) rows.push(row);
  return rows;
}

export function layout(lines: readonly TicketLine[]): Row[] {
  return lines.flatMap((line): Row[] => {
    if ('separator' in line) return [{ text: '-'.repeat(COLUMNS), bold: false, double: false }];
    const style = { bold: line.bold ?? false, double: line.double ?? false };
    const width = style.double ? COLUMNS_DOUBLE : COLUMNS;
    // Antes de acomodar: un reemplazo cambia el largo del texto.
    if ('text' in line) {
      return wrapText(toPrintable(line.text), width).map((text) => ({
        ...style,
        text: line.center ? ' '.repeat(Math.floor((width - text.length) / 2)) + text : text,
      }));
    }
    const right = toPrintable(line.right);
    const left = wrapText(toPrintable(line.left), width - right.length - 1);
    const last = left.pop() ?? '';
    return [...left, last.padEnd(width - right.length) + right].map((text) => ({ ...style, text }));
  });
}

// ---------------------------------------------------------------- acentos y reemplazos

/** CP850 de los caracteres que usa el español. */
export const CP850: Readonly<Record<string, number>> = {
  'á': 0xa0, 'é': 0x82, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ü': 0x81, 'ñ': 0xa4,
  'Á': 0xb5, 'É': 0x90, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9, 'Ü': 0x9a, 'Ñ': 0xa5,
  '¿': 0xa8, '¡': 0xad, '°': 0xf8, '·': 0xfa,
  '«': 0xae, '»': 0xaf, '½': 0xab, '¼': 0xac, '¾': 0xf3, 'ª': 0xa6, 'º': 0xa7,
};

/** Lo que no tiene ningún reemplazo. No es «?»: un «?» en el papel siempre lo escribió alguien. */
export const MISSING = '_';

/** Signos que escriben los celulares y los procesadores de texto. */
const SIGNS: Readonly<Record<string, string>> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'", 'ʼ': "'", '′': "'", '´': "'", '‹': "'", '›': "'",
  '“': '"', '”': '"', '„': '"', '‟': '"', '″': '"',
  '‐': '-', '‑': '-', '‒': '-', '–': '-', '—': '-', '―': '-', '−': '-',
  '…': '...', '•': '·', '×': 'x', '÷': '/', '⁄': '/', '→': '->', '←': '<-',
  '€': 'EUR', '©': '(c)', '®': '(r)', '™': '(tm)', 'ß': 'ss', 'æ': 'ae', 'Æ': 'AE', 'ø': 'o', 'Ø': 'O',
};

const OTHER_EMOJI = '(emoji)';
/** Los del catálogo (FOOD_EMOJI) y los que cambian una orden: «🚫 cebolla» tiene que llegar a cocina como «(no) cebolla». */
const EMOJI: Readonly<Record<string, string>> = {
  '🍕': '(pizza)', '🍗': '(pollo)', '🥤': '(refresco)', '🍟': '(papas)', '🍔': '(hamburguesa)', '🌭': '(hot dog)',
  '🌮': '(taco)', '🌯': '(burrito)', '🥪': '(sándwich)', '🍝': '(pasta)', '🥗': '(ensalada)', '🍲': '(guiso)',
  '🍤': '(camarón)', '🥩': '(carne)', '🧀': '(queso)', '🥖': '(pan)', '🍰': '(pastel)', '🍩': '(dona)',
  '🍪': '(galleta)', '🍦': '(helado)', '🍮': '(flan)', '🍺': '(cerveza)', '☕': '(café)', '🍫': '(chocolate)',
  '🚫': '(no)', '❌': '(no)', '✖': '(no)', '⛔': '(no)', '👎': '(no)',
  '✅': '(sí)', '✔': '(sí)', '👍': '(sí)', '👌': '(sí)', '🌶': '(picante)',
};

const graphemes = new Intl.Segmenter('es', { granularity: 'grapheme' });
const isPrintable = (char: string): boolean => (char >= ' ' && char <= '~') || Object.hasOwn(CP850, char);

function printableChar(char: string): string {
  if (isPrintable(char)) return char;
  if (/\s/u.test(char)) return ' ';
  const sign = SIGNS[char];
  if (sign !== undefined) return sign;
  if (/[\p{Cc}\p{Cf}\p{M}]/u.test(char)) return ''; // invisibles y acentos sueltos
  const plain = [...char.normalize('NFKD')].filter((c) => !/\p{M}/u.test(c));
  return plain.length > 0 && plain.every(isPrintable) ? plain.join('') : MISSING;
}

/**
 * El texto como puede salir en papel: cada signo fuera de CP850 cambia por algo legible. Un emoji nunca desaparece sin
 * rastro: cocina tiene que saber que la nota decía algo más. Junta los espacios.
 */
export function toPrintable(text: string): string {
  let out = '';
  for (const { segment } of graphemes.segment(text.normalize('NFC'))) {
    const base = segment.replace(/\uFE0E|\uFE0F|\p{Emoji_Modifier}/gu, ''); // variante de dibujo y tono de piel
    const keycap = /^([0-9#*])\u20E3$/u.exec(base);
    if (keycap) out += keycap[1]!;
    else if (/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(segment) && SIGNS[base] === undefined) {
      out += ` ${EMOJI[base] ?? OTHER_EMOJI} `;
    } else out += [...segment].map(printableChar).join('');
  }
  return out.replace(/\s+/gu, ' ').replace(/\(emoji\)(?: \(emoji\))+/gu, OTHER_EMOJI).trim();
}

/** Espera texto de `toPrintable`. Un carácter de control nunca llega a la impresora como comando. */
export const encodeCp850 = (text: string): Buffer =>
  Buffer.from([...text.normalize('NFC')].map((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code >= 0x20 && code < 0x7f ? code : (CP850[char] ?? MISSING.charCodeAt(0));
  }));

// ---------------------------------------------------------------- comandos

/** ESC @ (inicia) y FS . (apaga el modo chino de las genéricas, que junta los bytes altos de dos en dos). */
export const INIT = Buffer.from([0x1b, 0x40, 0x1c, 0x2e]);
/** ESC t n: página de códigos. */
export const codePage = (n: number): Buffer => Buffer.from([0x1b, 0x74, n]);
export const PAGE_CP850 = 2;
/** ESC p 0 27 112: pulso por la salida 0 (54 ms). Es el que la impresora entiende de lo que manda la v2. */
export const OPEN_DRAWER = Buffer.from([0x1b, 0x70, 0, 27, 112]);
/** Avanza el papel hasta pasar la cuchilla y corta (GS V 0, como la v2). */
export const CUT = Buffer.from([0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x00]);

const LF = Buffer.from([0x0a]);

export function encodeRows(rows: readonly Row[]): Buffer {
  return Buffer.concat(rows.flatMap((row) => [
    Buffer.from([0x1d, 0x21, row.double ? 0x11 : 0x00]), // GS !: tamaño
    Buffer.from([0x1b, 0x45, row.bold ? 1 : 0]), // ESC E: negritas
    encodeCp850(row.text),
    LF,
  ]));
}
