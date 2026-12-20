// «Cancelar el encargo de Laura»: se devuelve todo lo pagado y se dice por qué.

import { refundable } from '@pos/core';
import type { CancelInput, OrderDetail } from '@pos/contracts';
import { theOrder } from './lista';
import { ReembolsoDialog } from './ReembolsoDialog';

export function CancelarDialog({ detail: { order }, onClose, onCancel }: {
  readonly detail: OrderDetail;
  readonly onClose: () => void;
  /** Lanza si main no lo aceptó. */
  readonly onCancel: (input: CancelInput) => Promise<void>;
}) {
  return (
    <ReembolsoDialog
      title={`Cancelar ${theOrder(order)}`} pending={refundable(order.payments)} onClose={onClose}
      action={{ label: `Cancelar ${order.scheduledFor === null ? 'pedido' : 'encargo'}`, pendingLabel: 'Cancelando…', variant: 'danger' }}
      onConfirm={(refund) => onCancel({ id: order.id, ...refund })}
    />
  );
}
