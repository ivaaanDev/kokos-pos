// El ticket de prueba de la C1. Los renglones se escriben una sola vez: de aquí salen el HTML (método A) y los bytes
// ESC/POS (método C), para comparar lo mismo en papel. No es el recibo del negocio: ese sale de la base (ADR-005, D2).

import {
  COLUMNS, CUT, INIT, OPEN_DRAWER, PAGE_CP1252, PAGE_CP850, PAGE_CP858,
  codePage, encodeCp1252, encodeCp850, encodeRows, layout, type Row, type TicketLine,
} from './escpos';

export const ACCENTS = 'Piña, jamón, champiñón';
/** Debe salir en un solo renglón. Si se parte, la impresora es de menos columnas. */
export const RULER = '1234567890'.repeat(5).slice(0, COLUMNS);
export const LONG_ITEM = '1 x Pizza familiar mitad hawaiana y mitad mexicana con orilla de queso, extra jamón y extra champiñón';

const dateTime = (at: Date): string =>
  at.toLocaleString('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'short', timeStyle: 'medium', hour12: false });

export function customerLines(method: string, at: Date): TicketLine[] {
  return [
    { text: "KOKO'S PIZZA", center: true, bold: true, double: true },
    { text: 'PRUEBA DE IMPRESIÓN: NO ES UNA VENTA', center: true, bold: true },
    { text: method, center: true },
    { text: dateTime(at), center: true },
    { separator: true },
    { text: ACCENTS },
    { text: '¿Acentos? ¡Sí! ÁÉÍÓÚ Ñ áéíóú ñ ü' },
    { text: RULER },
    { separator: true },
    { left: '2 x Pizza grande de pepperoni', right: '$398.00' },
    { left: LONG_ITEM, right: '$812.00' },
    { left: 'Envío', right: '$40.00' },
    { separator: true },
    { left: 'TOTAL', right: '$1,250.00', bold: true, double: true },
    { text: '¡Gracias por su preferencia!', center: true },
  ];
}

export const KITCHEN_LINES: readonly TicketLine[] = [
  { text: 'ORDEN DE COCINA (PRUEBA)', center: true, bold: true },
  { text: 'FOLIO 27', center: true, bold: true, double: true },
  { text: 'DOMICILIO', bold: true },
  { separator: true },
  { text: '2 x PIZZA GRANDE', bold: true, double: true },
  { text: '* Pepperoni' },
  { text: '1 x PIZZA FAMILIAR', bold: true, double: true },
  { text: `* ${ACCENTS}` },
  { text: '* Orilla de queso' },
  { separator: true },
];

/** La misma frase con cada página de códigos: en el papel se ve cuál es la buena. */
function codePageSamples(): Buffer {
  const sample = (page: number, name: string, encode: (text: string) => Buffer) =>
    Buffer.concat([codePage(page), encode(`ESC t ${page} ${name}: ${ACCENTS}`), Buffer.from([0x0a])]);
  return Buffer.concat([
    Buffer.from([0x1d, 0x21, 0, 0x1b, 0x45, 0]), // letra normal
    sample(PAGE_CP850, 'CP850', encodeCp850),
    sample(PAGE_CP1252, 'CP1252', encodeCp1252),
    sample(PAGE_CP858, 'CP858', encodeCp850),
    codePage(PAGE_CP850),
  ]);
}

/** Un solo trabajo: ticket del cliente, cajón, corte, orden de cocina, corte. */
export function testTicketBytes(at: Date): Buffer {
  return Buffer.concat([
    INIT,
    codePage(PAGE_CP850),
    encodeRows(layout(customerLines('Método C: directo (RAW)', at))),
    codePageSamples(),
    OPEN_DRAWER,
    CUT,
    encodeRows(layout(KITCHEN_LINES)),
    CUT,
  ]);
}

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const rowHtml = (row: Row): string => {
  const classes = [row.bold ? 'bold' : '', row.double ? 'double' : ''].filter(Boolean).join(' ');
  return `<div${classes ? ` class="${classes}"` : ''}>${escapeHtml(row.text) || '&nbsp;'}</div>`;
};

/**
 * Dos páginas de 80 mm: si el driver corta por página, son dos cortes. Mismos renglones que el ESC/POS:
 * con Courier New (0.6 em de ancho) a 2.5 mm, 48 letras miden los 72 mm que imprime el cabezal.
 */
export function testTicketHtml(at: Date): string {
  const section = (lines: readonly TicketLine[]) => `<section>${layout(lines).map(rowHtml).join('')}</section>`;
  return `<!doctype html><html lang="es-MX"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Prueba de impresión</title>
<style>
@page { margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; }
section { box-sizing: border-box; width: 80mm; padding: 2mm 4mm; font: 2.5mm/1.3 'Courier New', monospace; }
section + section { break-before: page; }
div { white-space: pre; }
.bold { font-weight: 700; }
.double { font-size: 5mm; }
</style></head><body>${section(customerLines('Método A: driver de Windows', at))}${section(KITCHEN_LINES)}</body></html>`;
}
