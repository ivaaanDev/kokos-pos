// ESC/POS para una térmica de 80 mm, sin Electron ni Node más allá de Buffer. Lo usan la prueba de impresión (C1) y
// los renglones del recibo (D2, services/receipt.ts).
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
    if ('text' in line) {
      return wrapText(line.text, width).map((text) => ({
        ...style,
        text: line.center ? ' '.repeat(Math.floor((width - text.length) / 2)) + text : text,
      }));
    }
    const left = wrapText(line.left, width - line.right.length - 1);
    const last = left.pop() ?? '';
    return [...left, last.padEnd(width - line.right.length) + line.right].map((text) => ({ ...style, text }));
  });
}

// ---------------------------------------------------------------- acentos

/** CP850 de los caracteres que usa el español. CP858 es igual, salvo el símbolo del euro. */
const CP850: Readonly<Record<string, number>> = {
  'á': 0xa0, 'é': 0x82, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ü': 0x81, 'ñ': 0xa4,
  'Á': 0xb5, 'É': 0x90, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9, 'Ü': 0x9a, 'Ñ': 0xa5,
  '¿': 0xa8, '¡': 0xad, '°': 0xf8, '·': 0xfa,
};

const encode = (text: string, high: (char: string) => number | undefined): Buffer =>
  Buffer.from([...text.normalize('NFC')].map((char) => {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x20 && code < 0x7f) return code;
    return high(char) ?? 0x3f; // «?»: un carácter de control nunca llega a la impresora como comando
  }));

export const encodeCp850 = (text: string): Buffer => encode(text, (char) => CP850[char]);
/** CP1252 coincide con Unicode de 0xA0 a 0xFF. */
export const encodeCp1252 = (text: string): Buffer => encode(text, (char) => {
  const code = char.codePointAt(0) ?? 0;
  return code >= 0xa0 && code <= 0xff ? code : undefined;
});

// ---------------------------------------------------------------- comandos

/** ESC @ (inicia) y FS . (apaga el modo chino de las genéricas, que junta los bytes altos de dos en dos). */
export const INIT = Buffer.from([0x1b, 0x40, 0x1c, 0x2e]);
/** ESC t n: página de códigos. */
export const codePage = (n: number): Buffer => Buffer.from([0x1b, 0x74, n]);
export const PAGE_CP850 = 2;
export const PAGE_CP1252 = 16;
export const PAGE_CP858 = 19;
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
