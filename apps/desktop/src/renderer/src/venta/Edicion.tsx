// Un pedido guardado, en la pantalla de Venta: agregar, quitar, cambiar sus datos, cobrarlo o devolver lo que sobra.
// Todo se guarda en un solo paso, y cocina recibe solo lo que cambió.

import { useState } from 'react';
import { can, formatMXN, sumCents } from '@pos/core';
import type { Catalog, CurrentOperator, UpdatedOrder, UpdateInput } from '@pos/contracts';
import { Button, Dialog, type NoticeInput } from '@pos/ui';
import { isDue, orderName } from '../comandas/lista';
import { ReembolsoDialog } from '../comandas/ReembolsoDialog';
import type { WhenOpen } from '../corte/useCaja';
import { errorMessage } from '../lib/ipc';
import { Captura } from './Captura';
import { CobroDialog } from './CobroDialog';
import { customerLabel } from './draft';
import { editDiff, editView, hasChanges, lineMark, tellsKitchen, unsavedText, updatedNotice } from './editar';
import type { Edit, Editing } from './useEdit';

export interface EditActions {
  /** Se quiso salir con cambios: pregunta antes. */
  readonly isLeaving: boolean;
  readonly onLeave: () => void;
  readonly onStay: () => void;
  readonly onDiscard: () => void;
  readonly onSaved: (orderId: string, updated: UpdatedOrder, notice: NoticeInput) => void;
  readonly onWarn: (text: string) => void;
  /** Lo que se avisó ya se atendió. */
  readonly onCalm: () => void;
}

const SAVE = 'Guardar cambios';

export function Edicion({ catalog, editing, edit, operator, minDepositCents, actions, whenOpen, onReload }: {
  readonly catalog: Catalog;
  readonly editing: Editing;
  readonly edit: Edit;
  readonly operator: CurrentOperator;
  readonly minDepositCents: number;
  readonly actions: EditActions;
  readonly whenOpen: WhenOpen;
  /** Vuelve a leer el catálogo: main no aceptó algo. */
  readonly onReload: () => Promise<void>;
}) {
  const { detail, draft } = editing;
  const base = detail.order;
  const [open, setOpen] = useState<'cobro' | 'devolver' | null>(null);
  const close = (): void => setOpen(null);
  const view = editView(catalog, base, draft);
  const diff = editDiff(catalog, base, draft);
  const isChanged = hasChanges(base, draft);
  const isEmpty = draft.items.length === 0;
  const toKitchen = tellsKitchen(detail.kitchen, draft);

  /** Lanza si main no lo aceptó. */
  const commit = async (extra: Partial<Pick<UpdateInput, 'payment' | 'refund'>> = {}): Promise<void> => {
    try {
      const updated = await edit.save({ payment: null, refund: null, ...extra });
      const named = { folio: base.folio, customerName: customerLabel(draft), serviceType: draft.serviceType, scheduledFor: draft.scheduledFor ?? null };
      actions.onSaved(base.id, updated, updatedNotice(named, diff, updated, sumCents((extra.payment?.payments ?? []).map((p) => p.amountCents))));
    } catch (err) {
      await onReload();
      throw err;
    }
  };

  const save = (): void => {
    actions.onStay();
    if (isEmpty) actions.onWarn('El pedido no puede quedar vacío. Para quitar todo, cancélalo en Comandas.');
    else if (view.giveBackCents > 0) whenOpen(() => setOpen('devolver'));
    else commit().catch((err: unknown) => actions.onWarn(errorMessage(err)));
  };

  return (
    <Captura
      catalog={catalog} draft={draft} base={base} title={`Pedido ${base.folio}`} onChange={(next) => { actions.onCalm(); edit.change(next); }} onWarn={actions.onWarn}
      mark={(item) => lineMark(base, item, toKitchen)}
      action={<Button variant="ghost" isDisabled={edit.isSaving} onPress={actions.onLeave}>Volver</Button>}
      empty={(
        <div className="venta-order__empty">
          <strong>Sin productos</strong>
          <span>Para quitar todo, cancela el pedido en Comandas</span>
        </div>
      )}
      footer={<>
        <div className="venta-order__total">
          <span className="k-stack">
            <span>{view.giveBackCents > 0 ? 'Por devolver' : view.paidCents > 0 ? 'Resta' : 'Total'}</span>
            {view.paidCents > 0 && <span className="k-detail k-num">{`Total ${formatMXN(view.totalCents)} · Ya pagó ${formatMXN(view.paidCents)}`}</span>}
          </span>
          <output className={isEmpty ? 'k-total venta-order__zero' : 'k-total'}>{formatMXN(view.giveBackCents > 0 ? view.giveBackCents : view.owedCents)}</output>
        </div>
        {view.owedCents > 0 && can(operator, 'venta.cobrar') && (
          <Button variant="primary" isDisabled={isEmpty || edit.isSaving} onPress={() => whenOpen(() => setOpen('cobro'))}>{`Cobrar ${formatMXN(view.owedCents)}`}</Button>
        )}
        <Button isDisabled={isEmpty || !isChanged} pendingLabel={edit.isSaving ? 'Guardando…' : undefined} onPress={save}>{SAVE}</Button>
      </>}
    >
      {open === 'cobro' && (
        <CobroDialog
          title={`Cobrar ${orderName({ ...base, customerName: customerLabel(draft), serviceType: draft.serviceType, scheduledFor: draft.scheduledFor ?? null })}`}
          totalCents={view.owedCents} scheduledFor={draft.scheduledFor ?? null} minDepositCents={minDepositCents} onClose={close}
          saved={{
            paidCents: view.paidCents,
            delivery: draft.scheduledFor ? { isDue: isDue(draft.scheduledFor, new Date().toISOString()), inKitchen: detail.kitchen !== 'never' } : null,
          }}
          onCharge={({ payments, paysInFull, printTicket }, { markDelivered }) => commit({ payment: { payments: [...payments], paysInFull, printTicket, markDelivered } })}
        />
      )}
      {open === 'devolver' && view.giveBackCents > 0 && (
        <ReembolsoDialog
          title="Devolver lo que sobra" pending={view.refunds} action={{ label: 'Guardar y devolver', pendingLabel: 'Guardando…', variant: 'primary' }}
          onClose={close} onConfirm={(refund) => commit({ refund })}
        />
      )}
      {actions.isLeaving && (
        <Dialog
          title="Tienes cambios sin guardar" isOpen onClose={actions.onStay}
          actions={<>
            <Button variant="ghost" onPress={actions.onDiscard}>Descartar cambios</Button>
            <Button variant="primary" onPress={save}>{toKitchen && !diff.isEmpty ? 'Guardar y mandar a cocina' : SAVE}</Button>
          </>}
        >
          <p>{unsavedText(base, diff, toKitchen)}</p>
        </Dialog>
      )}
    </Captura>
  );
}
