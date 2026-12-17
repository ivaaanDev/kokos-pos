// Menú (catálogo), solo con `catalogo.editar`: Productos, Categorías, Especialidades y extras, y Zonas.
// HTML simple hasta la B2. Nada se borra: se desactiva dentro de cada ficha, y «Ver desactivados» los muestra.
// Todo el renglón abre la ficha. Aquí no se decide nada: main revisa cada cambio.

import { useCallback, useEffect, useId, useState } from 'react';
import { formatMXN, normalizeText } from '@pos/core';
import type { Catalog, CategoryView, DeliveryZoneView, ModifierGroupView, ModifierView, ProductView } from '@pos/contracts';
import { call, errorMessage } from '../lib/ipc';
import { CategoriaForm } from './menu/CategoriaForm';
import { GrupoForm } from './menu/GrupoForm';
import { ModificadorForm } from './menu/ModificadorForm';
import { ProductoForm } from './menu/ProductoForm';
import { chargeModeLabel, ZonaForm } from './menu/ZonaForm';

type Tab = 'productos' | 'categorias' | 'grupos' | 'zonas';

const TABS: Array<[Tab, string, string]> = [
  ['productos', 'Productos', 'Nuevo producto'],
  ['categorias', 'Categorías', 'Nueva categoría'],
  ['grupos', 'Especialidades y extras', 'Nuevo grupo'],
  ['zonas', 'Zonas', 'Nueva zona'],
];

type Editing =
  | { kind: 'producto'; item: ProductView | null }
  | { kind: 'categoria'; item: CategoryView | null }
  | { kind: 'grupo'; item: ModifierGroupView | null }
  | { kind: 'modificador'; group: ModifierGroupView; item: ModifierView | null }
  | { kind: 'zona'; item: DeliveryZoneView | null }
  | null;

const inactive = (active: boolean) => (active ? '' : ' · Desactivado');

export function Menu({ onBack }: { onBack: () => void }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [tab, setTab] = useState<Tab>('productos');
  const [editing, setEditing] = useState<Editing>(null);
  const [filter, setFilter] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const filterId = useId();

  const reload = useCallback(() => {
    call('catalog.get').then(setCatalog).catch((err: unknown) => setNotice({ text: errorMessage(err), error: true }));
  }, []);
  useEffect(reload, [reload]);

  const open = (next: NonNullable<Editing>) => { setNotice(null); setEditing(next); };
  const close = () => setEditing(null);
  const done = (text: string) => { setEditing(null); setNotice({ text }); reload(); };

  const key = normalizeText(filter);
  const visible = <T extends { name: string; active: boolean }>(list: readonly T[]): T[] =>
    list.filter((x) => (showInactive || x.active) && (key === '' || normalizeText(x.name).includes(key)));

  const newItem = (): NonNullable<Editing> => {
    switch (tab) {
      case 'productos': return { kind: 'producto', item: null };
      case 'categorias': return { kind: 'categoria', item: null };
      case 'grupos': return { kind: 'grupo', item: null };
      case 'zonas': return { kind: 'zona', item: null };
    }
  };

  let form = null;
  if (editing && catalog) {
    switch (editing.kind) {
      case 'producto': form = <ProductoForm catalog={catalog} initial={editing.item} onCancel={close} onDone={done} />; break;
      case 'categoria': form = <CategoriaForm initial={editing.item} onCancel={close} onDone={done} />; break;
      case 'grupo': form = <GrupoForm catalog={catalog} initial={editing.item} onCancel={close} onDone={done} />; break;
      case 'modificador': form = <ModificadorForm catalog={catalog} group={editing.group} initial={editing.item} onCancel={close} onDone={done} />; break;
      case 'zona': form = <ZonaForm initial={editing.item} onCancel={close} onDone={done} />; break;
    }
  }

  return (
    <section className="card wide">
      <div className="actions">
        <h2>Menú</h2>
        {/* Con un formulario abierto, su propio «Volver» regresa a la lista. */}
        {form ? null : <button type="button" onClick={onBack}>Volver</button>}
      </div>
      {notice ? <p className={notice.error ? 'form-error' : 'notice'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p> : null}

      {form ?? (
        <>
          <div className="actions" role="tablist" aria-label="Menú">
            {TABS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setNotice(null); }}>{label}</button>
            ))}
          </div>
          <div className="actions">
            <button type="button" className="primary" disabled={!catalog} onClick={() => open(newItem())}>
              {TABS.find(([id]) => id === tab)?.[2]}
            </button>
            <label htmlFor={filterId}>Buscar</label>
            <input id={filterId} type="text" value={filter} onChange={(e) => setFilter(e.target.value)} autoComplete="off" spellCheck={false} />
            <label className="check">
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Ver desactivados
            </label>
          </div>
          {catalog ? (
            <div role="tabpanel" aria-label={TABS.find(([id]) => id === tab)?.[1]}>
              {tab === 'productos' ? <Productos catalog={catalog} rows={visible(catalog.products)} onOpen={(item) => open({ kind: 'producto', item })} /> : null}
              {tab === 'categorias' ? <Categorias rows={visible(catalog.categories)} onOpen={(item) => open({ kind: 'categoria', item })} /> : null}
              {tab === 'grupos' ? (
                <Grupos catalog={catalog} showInactive={showInactive} filterKey={key}
                  onOpenGroup={(item) => open({ kind: 'grupo', item })}
                  onOpenModifier={(group, item) => open({ kind: 'modificador', group, item })} />
              ) : null}
              {tab === 'zonas' ? <Zonas rows={visible(catalog.zones)} onOpen={(item) => open({ kind: 'zona', item })} /> : null}
            </div>
          ) : <p>Cargando…</p>}
        </>
      )}
    </section>
  );
}

const Empty = () => <p className="hint">No hay nada que mostrar.</p>;

function Productos({ catalog, rows, onOpen }: { catalog: Catalog; rows: ProductView[]; onOpen: (p: ProductView) => void }) {
  if (rows.length === 0) return <Empty />;
  const categoryOf = (id: string) => catalog.categories.find((c) => c.id === id);
  return (
    <ul className="rows" aria-label="Productos">
      {rows.map((p) => {
        const c = categoryOf(p.categoryId);
        return (
          <li key={p.id}>
            <button type="button" className="row" onClick={() => onOpen(p)}>
              <span>{c?.emoji} <strong>{p.name}</strong> · {c?.name}{inactive(p.active)}</span>
              <strong>{formatMXN(p.priceCents)}</strong>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Categorias({ rows, onOpen }: { rows: CategoryView[]; onOpen: (c: CategoryView) => void }) {
  if (rows.length === 0) return <Empty />;
  return (
    <ul className="rows" aria-label="Categorías">
      {rows.map((c) => (
        <li key={c.id}>
          <button type="button" className="row" onClick={() => onOpen(c)}>
            <span>{c.emoji} <strong>{c.name}</strong>{inactive(c.active)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Por categoría. El grupo se llama igual en todas partes («Extras»); su categoría va como dato aparte. */
function Grupos({ catalog, showInactive, filterKey, onOpenGroup, onOpenModifier }: {
  catalog: Catalog;
  showInactive: boolean;
  filterKey: string;
  onOpenGroup: (g: ModifierGroupView) => void;
  onOpenModifier: (g: ModifierGroupView, m: ModifierView | null) => void;
}) {
  const matches = (name: string) => filterKey === '' || normalizeText(name).includes(filterKey);
  const sections = catalog.categories
    .map((category) => ({
      category,
      groups: catalog.groups
        .filter((g) => g.categoryId === category.id && (showInactive || g.active))
        .map((group) => ({
          group,
          modifiers: catalog.modifiers.filter((m) => m.groupId === group.id && (showInactive || m.active) && (matches(m.name) || matches(group.name))),
        }))
        .filter(({ group, modifiers }) => matches(group.name) || modifiers.length > 0),
    }))
    .filter(({ groups }) => groups.length > 0);
  if (sections.length === 0) return <Empty />;

  return (
    <div>
      {sections.map(({ category, groups }) => (
        <section key={category.id} aria-label={category.name}>
          <h3>{category.emoji} {category.name}{inactive(category.active)}</h3>
          {groups.map(({ group, modifiers }) => (
            <div key={group.id} className="subcard" role="group" aria-label={`${group.name} de ${category.name}`}>
              <button type="button" className="row" onClick={() => onOpenGroup(group)}>
                <span><strong>{group.name}</strong> · {group.isSpecialty ? 'Especialidades' : 'Extras'} · {category.name}{inactive(group.active)}</span>
              </button>
              <ul className="rows">
                {modifiers.map((m) => (
                  <li key={m.id}>
                    <button type="button" className="row" onClick={() => onOpenModifier(group, m)}>
                      <span>{m.name}{inactive(m.active)}</span>
                      <span>{group.isSpecialty ? 'Precio extra del producto' : formatMXN(m.priceCents)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {group.active ? (
                <button type="button" onClick={() => onOpenModifier(group, null)}>
                  {group.isSpecialty ? 'Agregar especialidad' : 'Agregar extra'} a {group.name}
                </button>
              ) : null}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function Zonas({ rows, onOpen }: { rows: DeliveryZoneView[]; onOpen: (z: DeliveryZoneView) => void }) {
  if (rows.length === 0) return <Empty />;
  return (
    <ul className="rows" aria-label="Zonas">
      {rows.map((z) => (
        <li key={z.id}>
          <button type="button" className="row" onClick={() => onOpen(z)}>
            <span><strong>{z.name}</strong> · {chargeModeLabel(z.chargeMode)}{inactive(z.active)}</span>
            <strong>{formatMXN(z.costCents)}</strong>
          </button>
        </li>
      ))}
    </ul>
  );
}
