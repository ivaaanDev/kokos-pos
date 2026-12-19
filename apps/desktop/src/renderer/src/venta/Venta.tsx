// Venta: la pantalla principal. A la izquierda el catálogo; a la derecha, el pedido en curso.
// Aquí no se decide ningún precio: los importes son para mostrar y main los calcula otra vez al guardar.

import { useEffect, useState } from 'react';
import { can, formatMXN } from '@pos/core';
import type { Catalog, CurrentOperator, ProductView } from '@pos/contracts';
import { Button, Chip, ChipGroup, Icon, OrderInfo, OrderLine, ProductTile, SearchField, ShoppingBag } from '@pos/ui';
import { call, errorMessage } from '../lib/ipc';
import { CobroDialog } from './CobroDialog';
import { DatosDialog } from './DatosDialog';
import {
  addPlain, customerLabel, draftView, hasRoom, infoDetail, optionGroups, putItem, saveLabel, sellableCategories, sellableProducts, setInfo, type Draft,
} from './draft';
import { ProductoDialog } from './ProductoDialog';
import type { Sale } from './useSale';

const ALL = 'todas';
const FULL = 'El pedido ya tiene 60 renglones. Guárdalo y empieza otro.';

type Open = { kind: 'producto'; product: ProductView; index: number | null } | { kind: 'datos'; needsName: boolean } | { kind: 'cobro' } | null;

export function Venta({ operator, sale }: { readonly operator: CurrentOperator; readonly sale: Sale }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [minDeposit, setMinDeposit] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Se leen cada vez que se entra a Venta: en Menú y en Ajustes pudieron cambiar.
  useEffect(() => {
    const fail = (err: unknown): void => setError(errorMessage(err));
    call('catalog.get').then(setCatalog, fail);
    call('sale.minDeposit').then(({ cents }) => setMinDeposit(cents), fail);
  }, []);

  if (error) return <p role="alert" className="marco__message">{error}</p>;
  if (!catalog || minDeposit === null || !sale.draft) return <p className="marco__message">Cargando…</p>;
  return (
    <Caja
      catalog={catalog} draft={sale.draft} sale={sale} minDepositCents={minDeposit}
      canSave={can(operator, 'comanda.crear')} canCharge={can(operator, 'venta.cobrar')}
      onReload={async () => {
        // Si no se pudo leer, se queda el de antes: el cobro ya está enseñando por qué no pasó.
        await call('catalog.get').then(setCatalog, () => undefined);
      }}
    />
  );
}

function Caja({ catalog, draft, sale, minDepositCents, canSave, canCharge, onReload }: {
  readonly catalog: Catalog;
  readonly draft: Draft;
  readonly sale: Sale;
  readonly minDepositCents: number;
  readonly canSave: boolean;
  readonly canCharge: boolean;
  /** Vuelve a leer el catálogo: main no aceptó el cobro porque algo cambió. */
  readonly onReload: () => Promise<void>;
}) {
  const [category, setCategory] = useState(ALL);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Open>(null);
  const isSearching = search.trim() !== '';
  const products = sellableProducts(catalog, category === ALL ? null : category, search);
  const view = draftView(catalog, draft);
  const isEmpty = draft.items.length === 0;
  const close = (): void => setOpen(null);

  const touch = (product: ProductView): void => {
    if (optionGroups(catalog, product).length > 0) {
      if (hasRoom(draft)) setOpen({ kind: 'producto', product, index: null });
      else sale.warn(FULL);
      return;
    }
    const next = addPlain(draft, product.id);
    if (next) sale.change(next);
    else sale.warn(FULL);
  };

  const save = (): void => {
    if (draft.serviceType === 'dine_in' && !draft.customerName) setOpen({ kind: 'datos', needsName: true });
    else void sale.save();
  };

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
          <h2 id="pedido-title" className="k-section">Pedido</h2>
          {!isEmpty && <Button variant="ghost" isDisabled={sale.isSaving} onPress={sale.clear}>Vaciar</Button>}
        </header>
        <div className="venta-order__info">
          <OrderInfo name={customerLabel(draft)} detail={infoDetail(catalog, draft)} onPress={() => setOpen({ kind: 'datos', needsName: false })} />
        </div>

        {isEmpty && sale.changeCents !== null ? (
          <div className="venta-order__empty" role="status">
            <span>Cambio</span>
            <span className="k-total">{formatMXN(sale.changeCents)}</span>
            <span>Toca un producto para el siguiente pedido</span>
          </div>
        ) : isEmpty ? (
          <div className="venta-order__empty">
            <Icon icon={ShoppingBag} />
            <strong>Sin productos aún</strong>
            <span>Toca un producto para empezar</span>
          </div>
        ) : (
          <div className="venta-order__lines">
            {view.lines.map((line, index) => {
              const product = catalog.products.find((p) => p.id === draft.items[index]?.productId);
              return (
                <OrderLine
                  key={index} quantity={line.quantity} name={line.name} details={line.details} amount={formatMXN(line.amountCents)}
                  {...(product ? { onPress: () => setOpen({ kind: 'producto', product, index }) } : {})}
                />
              );
            })}
            {view.delivery && <OrderLine name={view.delivery.name} details={[view.delivery.detail]} amount={formatMXN(view.delivery.amountCents)} />}
          </div>
        )}

        <footer className="venta-order__footer">
          {/* Con el cambio a la vista, un «$0.00» grande abajo se confunde con él. */}
          {!(isEmpty && sale.changeCents !== null) && (
            <div className="venta-order__total">
              <span>Total</span>
              <output className={isEmpty ? 'k-total venta-order__zero' : 'k-total'}>{formatMXN(view.totalCents)}</output>
            </div>
          )}
          {/* Un pedido de $0.00 no tiene nada que cobrar: se guarda. */}
          {canCharge && (
            <Button variant="primary" isDisabled={view.totalCents === 0 || sale.isSaving} onPress={() => setOpen({ kind: 'cobro' })}>
              {isEmpty ? 'Cobrar' : `Cobrar ${formatMXN(view.totalCents)}`}
            </Button>
          )}
          {canSave && <Button isDisabled={isEmpty} pendingLabel={sale.isSaving ? 'Guardando…' : undefined} onPress={save}>{saveLabel(draft)}</Button>}
        </footer>
      </section>

      {open?.kind === 'producto' && (
        <ProductoDialog
          catalog={catalog} product={open.product} item={open.index === null ? null : (draft.items[open.index] ?? null)} onClose={close}
          onSave={(item) => { sale.change(putItem(draft, open.index, item)); close(); }}
          onRemove={() => { sale.change(putItem(draft, open.index, null)); close(); }}
        />
      )}
      {open?.kind === 'cobro' && (
        <CobroDialog
          totalCents={view.totalCents} scheduledFor={draft.scheduledFor ?? null} minDepositCents={minDepositCents} onClose={close}
          onCharge={async (payments) => {
            try {
              await sale.charge(payments);
            } catch (err) {
              await onReload();
              throw err;
            }
          }}
        />
      )}
      {open?.kind === 'datos' && (
        <DatosDialog
          catalog={catalog} draft={draft} needsName={open.needsName} onClose={close}
          onSave={(info) => {
            const next = setInfo(draft, info);
            if (open.needsName) void sale.save(next); // se abrió por «Guardar mesa»: termina lo que se pidió
            else sale.change(next);
            close();
          }}
        />
      )}
    </div>
  );
}
