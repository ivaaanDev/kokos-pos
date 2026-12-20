// Lo que un pedido guardado conserva al editarlo: sus renglones y su zona valen lo que valían, aunque el Menú haya cambiado.
// En vez de otra cuenta, se arma el catálogo como era para ese renglón y se usa la misma de siempre.

import type { Order, ProductLine } from '@pos/core';
import type { Catalog, ProductView } from '@pos/contracts';

/** El renglón guardado que es este, o null si es nuevo. */
export const savedLine = (base: Order | null, item: { readonly id?: string }): ProductLine | null =>
  base?.lines.find((line): line is ProductLine => line.kind === 'product' && line.id === item.id) ?? null;

/** El producto y las opciones de ese renglón, con su nombre y sus precios de entonces. */
export function lineCatalog(catalog: Catalog, line: ProductLine): { readonly catalog: Catalog; readonly product: ProductView } {
  const today = catalog.products.find((p) => p.id === line.productId);
  const { productId: id, name, unitPriceCents: priceCents, chargesDelivery, freeSpecialties, extraSpecialtyPriceCents } = line;
  return {
    product: { id, name, priceCents, chargesDelivery, freeSpecialties, extraSpecialtyPriceCents, categoryId: today?.categoryId ?? '', active: today?.active ?? false },
    catalog: {
      ...catalog,
      modifiers: catalog.modifiers.map((m) => {
        const kept = line.modifiers.find((k) => k.modifierId === m.id);
        return kept ? { ...m, name: kept.name, priceCents: kept.priceCents } : m;
      }),
    },
  };
}

/** Su zona con el costo de entonces, y disponible aunque ya esté desactivada. */
export function zoneCatalog(catalog: Catalog, base: Order | null): Catalog {
  const kept = base?.lines.find((line) => line.kind === 'delivery');
  if (!kept) return catalog;
  return {
    ...catalog,
    zones: catalog.zones.map((z) => (z.id === kept.zoneId ? { ...z, name: kept.name, costCents: kept.unitPriceCents, chargeMode: kept.chargeMode, active: true } : z)),
  };
}
