// Catálogo de Koko's (REGLAS-NEGOCIO, «Catálogo»): lo que comparten main, el contrato y la ventana.

/**
 * Emoji que puede llevar una categoría: la rejilla de 24 del diseño (Figma, «Caja / Menú / Categoría / formulario»),
 * en el mismo orden. Cada uno es un solo code point, para que se vea igual en Windows y en los celulares.
 */
export const FOOD_EMOJI = [
  '🍕', '🍗', '🥤', '🍟', '🍔', '🌭', '🌮', '🌯',
  '🥪', '🍝', '🥗', '🍲', '🍤', '🥩', '🧀', '🥖',
  '🍰', '🍩', '🍪', '🍦', '🍮', '🍺', '☕', '🍫',
] as const;

export type FoodEmoji = (typeof FOOD_EMOJI)[number];

/** Cómo cobra el envío una zona: una vez por pedido, o por cada artículo que cobra envío. */
export const DELIVERY_MODES = ['per_trip', 'per_item'] as const;

export type DeliveryMode = (typeof DELIVERY_MODES)[number];

/** Un producto se puede vender si él y su categoría están activos. */
export const isSellable = (product: { readonly active: boolean }, category: { readonly active: boolean }): boolean =>
  product.active && category.active;

/** Se guarda igual: el precio 0 es válido, pero conviene revisarlo. */
export const WARN_ZERO_PRICE = 'El precio es $0.00. Revisa que sea correcto.';
