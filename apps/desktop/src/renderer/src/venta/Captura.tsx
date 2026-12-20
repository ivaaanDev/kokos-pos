// Lo común a un pedido nuevo y a uno guardado que se edita: el catálogo a la izquierda y, en el panel, los datos y los renglones.
// Aquí no se decide ningún precio: los importes son para mostrar y main los calcula otra vez al guardar.

import { useState, type ReactNode } from 'react';
import { formatMXN, type Order } from '@pos/core';
import type { Catalog, ProductView } from '@pos/contracts';
import { Chip, ChipGroup, OrderInfo, OrderLine, ProductTile, SearchField } from '@pos/ui';
import { DatosDialog } from './DatosDialog';
import { addPlain, customerLabel, draftView, hasRoom, infoDetail, optionGroups, putItem, sellableCategories, sellableProducts, setInfo, type Draft, type DraftItem } from './draft';
import { lineCatalog, savedLine, zoneCatalog } from './guardado';
import { ProductoDialog } from './ProductoDialog';

const ALL = 'todas';
const FULL = 'El pedido ya tiene 60 renglones. Guárdalo y empieza otro.';

type Open = { kind: 'producto'; product: ProductView; index: number | null } | { kind: 'datos' } | null;

export function Captura({ catalog, draft, base = null, title, action, empty, footer, mark, onChange, onWarn, children }: {
  readonly catalog: Catalog;
  readonly draft: Draft;
  /** El pedido guardado que se edita. */
  readonly base?: Order | null;
  readonly title: string;
  /** Junto al título: «Vaciar» o «Volver». */
  readonly action: ReactNode;
  /** Lo que se ve sin renglones. */
  readonly empty: ReactNode;
  readonly footer: ReactNode;
  /** Una línea más en el detalle de un renglón, o null. */
  readonly mark?: (item: DraftItem) => string | null;
  readonly onChange: (next: Draft) => void;
  readonly onWarn: (text: string) => void;
  /** Los diálogos propios de cada pantalla. */
  readonly children?: ReactNode;
}) {
  const [category, setCategory] = useState(ALL);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Open>(null);
  const isSearching = search.trim() !== '';
  const products = sellableProducts(catalog, category === ALL ? null : category, search);
  const withZone = zoneCatalog(catalog, base);
  const view = draftView(catalog, draft, base);
  const close = (): void => setOpen(null);

  const touch = (product: ProductView): void => {
    if (optionGroups(catalog, product).length > 0) {
      if (hasRoom(draft)) setOpen({ kind: 'producto', product, index: null });
      else onWarn(FULL);
      return;
    }
    const next = addPlain(draft, product.id, base);
    if (next) onChange(next);
    else onWarn(FULL);
  };

  const openItem = open?.kind === 'producto' && open.index !== null ? (draft.items[open.index] ?? null) : null;
  const openSaved = openItem && savedLine(base, openItem);

  return (
    <div className="venta">
      <section className="venta-catalog" aria-label="Productos">
        <SearchField label="Buscar producto" value={search} onChange={setSearch} />
        <ChipGroup label="Categorías" value={isSearching ? ALL : category} onChange={(id) => { setCategory(id); setSearch(''); }}>
          {[
            <Chip key={ALL} id={ALL}>Todas</Chip>,
            ...sellableCategories(catalog).map((c) => <Chip key={c.id} id={c.id} emoji={c.emoji}>{c.name}</Chip>),
          ]}
        </ChipGroup>
        <div className="venta-catalog__grid">
          {products.map(({ product, category: c }) => (
            <ProductTile key={product.id} name={product.name} price={formatMXN(product.priceCents)} emoji={c.emoji} onPress={() => touch(product)} />
          ))}
        </div>
        {products.length === 0 && (
          <p className="venta-catalog__empty">{isSearching ? `No hay productos con «${search.trim()}».` : 'Aún no hay productos. Agrégalos en Menú.'}</p>
        )}
      </section>

      <section className="venta-order" aria-labelledby="pedido-title">
        <header className="venta-order__header">
          <h2 id="pedido-title" className="k-section">{title}</h2>
          {action}
        </header>
        <div className="venta-order__info">
          <OrderInfo name={customerLabel(draft)} detail={infoDetail(withZone, draft)} onPress={() => setOpen({ kind: 'datos' })} />
        </div>

        {draft.items.length === 0 ? empty : (
          <div className="venta-order__lines">
            {view.lines.map((line, index) => {
              const item = draft.items[index]!;
              const saved = savedLine(base, item);
              const product = saved ? lineCatalog(catalog, saved).product : catalog.products.find((p) => p.id === item.productId);
              const note = mark?.(item) ?? null;
              return (
                <OrderLine
                  key={item.id ?? index} quantity={line.quantity} name={line.name} details={note === null ? line.details : [...line.details, note]} amount={formatMXN(line.amountCents)}
                  {...(product ? { onPress: () => setOpen({ kind: 'producto', product, index }) } : {})}
                />
              );
            })}
            {view.delivery && <OrderLine name={view.delivery.name} details={[view.delivery.detail]} amount={formatMXN(view.delivery.amountCents)} />}
          </div>
        )}

        <footer className="venta-order__footer">{footer}</footer>
      </section>

      {open?.kind === 'producto' && (
        <ProductoDialog
          catalog={openSaved ? lineCatalog(catalog, openSaved).catalog : catalog} product={open.product} item={openItem}
          savedIds={openSaved?.modifiers.map((m) => m.modifierId) ?? []} onClose={close}
          onSave={(item) => { onChange(putItem(draft, open.index, item)); close(); }}
          onRemove={() => { onChange(putItem(draft, open.index, null)); close(); }}
        />
      )}
      {open?.kind === 'datos' && (
        <DatosDialog
          catalog={withZone} draft={draft} isSaved={base !== null} savedFor={base?.scheduledFor ?? null} onClose={close}
          onSave={(info) => { onChange(setInfo(draft, info)); close(); }}
        />
      )}
      {children}
    </div>
  );
}
