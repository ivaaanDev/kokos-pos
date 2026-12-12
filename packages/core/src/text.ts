// Texto para comparar y buscar: minúsculas y sin acentos. De Mostrador (text.ts). Se usa para las columnas `name_key`.
// Si esta función cambia, hay que recalcular lo ya guardado.

/** «Café  Molido» → «cafe molido». Quita acentos y diéresis, pasa a minúsculas y junta los espacios. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('es-MX')
    .replace(/\s+/gu, ' ')
    .trim();
}
