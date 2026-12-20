// Venta: la pantalla principal. A la izquierda el catálogo; a la derecha, el pedido en curso o el guardado que se está editando.

import { useEffect, useState } from 'react';
import { can, formatMXN } from '@pos/core';
import type { Catalog, CurrentOperator } from '@pos/contracts';
import { Button, Icon, ShoppingBag } from '@pos/ui';
import type { WhenOpen } from '../corte/useCaja';
import { call, errorMessage } from '../lib/ipc';
import { Captura } from './Captura';
import { CobroDialog } from './CobroDialog';
import { DatosDialog } from './DatosDialog';
import { draftView, saveLabel, setInfo, type Draft } from './draft';
import { Edicion, type EditActions } from './Edicion';
import type { Edit } from './useEdit';
import type { Sale } from './useSale';

export function Venta({ operator, sale, edit, editActions, whenOpen }: {
  readonly operator: CurrentOperator;
  readonly sale: Sale;
  readonly edit: Edit;
  readonly editActions: EditActions;
  /** Cobrar y devolver piden la caja abierta: si no lo está, ofrece abrirla y luego sigue. */
  readonly whenOpen: WhenOpen;
}) {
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
  if (!catalog || minDeposit === null || !sale.draft || !edit.isReady) return <p className="marco__message">Cargando…</p>;
  // Si no se pudo leer, se queda el de antes: el diálogo ya está enseñando por qué no pasó.
  const reload = (): Promise<void> => call('catalog.get').then(setCatalog, () => undefined);
  if (edit.current) {
    return (
      <Edicion
        key={edit.current.detail.order.id} catalog={catalog} editing={edit.current} edit={edit} operator={operator} minDepositCents={minDeposit}
        actions={editActions} whenOpen={whenOpen} onReload={reload}
      />
    );
  }
  return (
    <Caja
      catalog={catalog} draft={sale.draft} sale={sale} minDepositCents={minDeposit}
      canSave={can(operator, 'comanda.crear')} canCharge={can(operator, 'venta.cobrar')} whenOpen={whenOpen} onReload={reload}
    />
  );
}

function Caja({ catalog, draft, sale, minDepositCents, canSave, canCharge, whenOpen, onReload }: {
  readonly catalog: Catalog;
  readonly draft: Draft;
  readonly sale: Sale;
  readonly minDepositCents: number;
  readonly canSave: boolean;
  readonly canCharge: boolean;
  readonly whenOpen: WhenOpen;
  /** Vuelve a leer el catálogo: main no aceptó el cobro porque algo cambió. */
  readonly onReload: () => Promise<void>;
}) {
  const [open, setOpen] = useState<'cobro' | 'nombre' | null>(null);
  const { totalCents } = draftView(catalog, draft);
  const isEmpty = draft.items.length === 0;
  const close = (): void => setOpen(null);

  const save = (): void => {
    if (draft.serviceType === 'dine_in' && !draft.customerName) setOpen('nombre');
    else void sale.save();
  };

  return (
    <Captura
      catalog={catalog} draft={draft} title="Pedido" onChange={sale.change} onWarn={sale.warn}
      action={!isEmpty && <Button variant="ghost" isDisabled={sale.isSaving} onPress={sale.clear}>Vaciar</Button>}
      empty={sale.changeCents !== null ? (
        <div className="venta-order__empty" role="status">
          <span>Cambio</span>
          <span className="k-total">{formatMXN(sale.changeCents)}</span>
          <span>Toca un producto para el siguiente pedido</span>
        </div>
      ) : (
        <div className="venta-order__empty">
          <Icon icon={ShoppingBag} />
          <strong>Sin productos aún</strong>
          <span>Toca un producto para empezar</span>
        </div>
      )}
      footer={<>
        {/* Con el cambio a la vista, un «$0.00» grande abajo se confunde con él. */}
        {!(isEmpty && sale.changeCents !== null) && (
          <div className="venta-order__total">
            <span>Total</span>
            <output className={isEmpty ? 'k-total venta-order__zero' : 'k-total'}>{formatMXN(totalCents)}</output>
          </div>
        )}
        {/* Un pedido de $0.00 no tiene nada que cobrar: se guarda. */}
        {canCharge && (
          <Button variant="primary" isDisabled={totalCents === 0 || sale.isSaving} onPress={() => whenOpen(() => setOpen('cobro'))}>
            {isEmpty ? 'Cobrar' : `Cobrar ${formatMXN(totalCents)}`}
          </Button>
        )}
        {canSave && <Button isDisabled={isEmpty} pendingLabel={sale.isSaving ? 'Guardando…' : undefined} onPress={save}>{saveLabel(draft)}</Button>}
      </>}
    >
      {open === 'cobro' && (
        <CobroDialog
          totalCents={totalCents} scheduledFor={draft.scheduledFor ?? null} minDepositCents={minDepositCents} onClose={close}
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
      {open === 'nombre' && (
        <DatosDialog
          catalog={catalog} draft={draft} needsName={saveLabel} onClose={close}
          onSave={(info) => { void sale.save(setInfo(draft, info)); close(); }} // termina lo que se pidió
        />
      )}
    </Captura>
  );
}
