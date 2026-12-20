// Un producto antes de entrar al pedido, o uno que ya está: opciones, nota para cocina y cantidad.

import { useState } from 'react';
import { formatMXN, ORDER_LIMITS } from '@pos/core';
import type { Catalog, ProductView } from '@pos/contracts';
import { Button, Dialog, ModifierTile, Quantity, TextField } from '@pos/ui';
import { itemAmount, optionDetail, optionGroups, specialtyCounter, type DraftItem } from './draft';

export function ProductoDialog({ catalog, product, item, savedIds = [], onClose, onSave, onRemove }: {
  readonly catalog: Catalog;
  readonly product: ProductView;
  /** El renglón que se edita, o null si es nuevo. */
  readonly item: DraftItem | null;
  /** Las opciones que ya tenía al guardarse: aunque se hayan desactivado, se pueden quedar. */
  readonly savedIds?: readonly string[];
  readonly onClose: () => void;
  readonly onSave: (item: DraftItem) => void;
  readonly onRemove: () => void;
}) {
  const [modifierIds, setModifierIds] = useState<readonly string[]>(item?.modifierIds ?? []);
  const [quantity, setQuantity] = useState(item?.quantity ?? 1);
  const [note, setNote] = useState(item?.note ?? '');
  const groups = optionGroups(catalog, product);
  // Una opción que se desactivó mientras estaba en el pedido: se enseña para poder quitarla.
  const visible = new Set(groups.flatMap((g) => g.modifiers.map((m) => m.id)));
  const gone = catalog.modifiers.filter((m) => item?.modifierIds.includes(m.id) && !visible.has(m.id));

  const toggle = (id: string, isSelected: boolean): void =>
    setModifierIds((prev) => (isSelected ? [...prev, id] : prev.filter((x) => x !== id)));
  const isFull = modifierIds.length >= ORDER_LIMITS.modifiers;
  const amount = formatMXN(itemAmount(catalog, product, modifierIds, quantity));
  const save = (): void => onSave({ productId: product.id, quantity, modifierIds: [...modifierIds], note: note.trim() || undefined });

  return (
    <Dialog
      title={product.name} isOpen wide onClose={onClose}
      footerStart={
        <div className="venta-dialog__start">
          <Quantity value={quantity} max={ORDER_LIMITS.quantity} onChange={setQuantity} />
          {item && <Button variant="danger" onPress={onRemove}>Quitar del pedido</Button>}
        </div>
      }
      actions={<>
        <Button variant="ghost" onPress={onClose}>Volver</Button>
        <Button variant="primary" onPress={save}>{`${item ? 'Guardar' : 'Agregar'} ${amount}`}</Button>
      </>}
    >
      {groups.map(({ group, modifiers }) => (
        <section key={group.id} className="venta-options" aria-label={group.name}>
          <header className="venta-options__header">
            <div className="k-stack">
              <h3 className="k-section">{group.name}</h3>
              {group.isSpecialty && <span className="k-detail">Elige una o varias (mitad y mitad)</span>}
            </div>
            {group.isSpecialty && <span role="status" className="k-amount">{specialtyCounter(catalog, product, modifierIds)}</span>}
          </header>
          <div className="venta-options__grid">
            {modifiers.map((modifier) => {
              const isSelected = modifierIds.includes(modifier.id);
              return (
                <ModifierTile
                  key={modifier.id} name={modifier.name} detail={optionDetail(catalog, product, modifierIds, modifier)}
                  isSelected={isSelected} isDisabled={isFull && !isSelected} onChange={(next) => toggle(modifier.id, next)}
                />
              );
            })}
          </div>
        </section>
      ))}
      {gone.length > 0 && (
        <section className="venta-options" aria-label="Ya no están a la venta">
          <h3 className="k-section">Ya no están a la venta</h3>
          <div className="venta-options__grid">
            {gone.map((modifier) => {
              const isSelected = modifierIds.includes(modifier.id);
              return <ModifierTile key={modifier.id} name={modifier.name} detail={savedIds.includes(modifier.id) ? 'Ya estaba en el pedido' : 'Quítala para guardar'} isSelected={isSelected} isDisabled={!isSelected} onChange={(next) => toggle(modifier.id, next)} />;
            })}
          </div>
        </section>
      )}
      <TextField label="Nota para cocina" placeholder="Por ejemplo: sin cebolla" value={note} maxLength={ORDER_LIMITS.itemNote} onChange={setNote} />
    </Dialog>
  );
}
