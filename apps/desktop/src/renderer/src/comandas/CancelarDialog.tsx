// «Cancelar el encargo de Laura»: cómo se devuelve cada pago y por qué se cancela. Cuánto se devuelve lo calcula main.

import { useRef, useState } from 'react';
import { formatMXN, ORDER_LIMITS, refundable, sumCents, type PaymentMethod, type Refundable, type Payment } from '@pos/core';
import type { CancelInput, OrderDetail } from '@pos/contracts';
import { Button, Chip, ChipGroup, Dialog, InlineMessage, OptionGroup, paymentMethodOption, TextField } from '@pos/ui';
import { errorMessage } from '../lib/ipc';
import { theOrder } from './lista';

const REASONS = ['Lo pidió el cliente', 'Error al capturar'];

interface Pick { readonly id: string; readonly method: PaymentMethod }
type Picks = Readonly<Record<string, Pick>>;

/** El UUID de cada reembolso nace aquí, al abrir el diálogo, y no cambia en los reintentos: main reconoce la misma petición. */
const picksFor = (pending: ReadonlyArray<Refundable<Payment>>, current: Picks = {}): Picks =>
  Object.fromEntries(pending.map(({ payment }) => [payment.id, current[payment.id] ?? { id: crypto.randomUUID(), method: payment.method }]));

export function CancelarDialog({ detail: { order }, onClose, onCancel }: {
  readonly detail: OrderDetail;
  readonly onClose: () => void;
  /** Lanza si main no lo aceptó. */
  readonly onCancel: (input: CancelInput) => Promise<void>;
}) {
  const pending = refundable(order.payments);
  const [picks, setPicks] = useState<Picks>(() => picksFor(pending));
  const [reason, setReason] = useState('');
  const [needsReason, setNeedsReason] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCancelling, setCancelling] = useState(false);
  /** Además del estado: dos toques seguidos no alcanzan a ver el cambio de estado. */
  const cancelling = useRef(false);

  // Los pagos cambiaron con el diálogo abierto: los nuevos estrenan su UUID y los demás conservan el suyo.
  if (pending.length !== Object.keys(picks).length || pending.some(({ payment }) => !picks[payment.id])) setPicks(picksFor(pending, picks));

  const cashCents = sumCents(pending.filter(({ payment }) => picks[payment.id]?.method === 'cash').map(({ cents }) => cents));
  const hasOther = pending.some(({ payment }) => picks[payment.id]?.method !== 'cash');
  const noun = order.scheduledFor === null ? 'pedido' : 'encargo';

  const cancel = async (): Promise<void> => {
    if (cancelling.current) return;
    if (reason.trim() === '') {
      setNeedsReason(true);
      return;
    }
    cancelling.current = true;
    setCancelling(true);
    setError(null);
    try {
      await onCancel({ id: order.id, reason: reason.trim(), refunds: Object.entries(picks).map(([paymentId, pick]) => ({ ...pick, paymentId })) });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setCancelling(false);
      cancelling.current = false;
    }
  };

  return (
    <Dialog
      title={`Cancelar ${theOrder(order)}`} isOpen onClose={() => { if (!cancelling.current) onClose(); }}
      actions={<>
        <Button variant="ghost" isDisabled={isCancelling} onPress={onClose}>Volver</Button>
        <Button variant="danger" pendingLabel={isCancelling ? 'Cancelando…' : undefined} onPress={() => { void cancel(); }}>{`Cancelar ${noun}`}</Button>
      </>}
    >
      {pending.map(({ payment, cents }) => {
        const name = paymentMethodOption(payment.method).label;
        const options = payment.method === 'cash'
          ? [{ id: 'cash', name, detail: 'Del cajón' }]
          : [{ id: payment.method, name, detail: 'Como pagó' }, { id: 'cash', name: paymentMethodOption('cash').label, detail: 'Del cajón' }];
        return (
          <OptionGroup
            key={payment.id} label={`Devolver ${formatMXN(cents)} por`} value={picks[payment.id]?.method ?? payment.method} options={options}
            onChange={(method) => {
              if (!cancelling.current) setPicks((current) => ({ ...current, [payment.id]: { ...current[payment.id]!, method: method as PaymentMethod } }));
            }}
          />
        );
      })}
      {cashCents > 0 && <InlineMessage kind="warning">{`Saca ${formatMXN(cashCents)} del cajón.`}</InlineMessage>}
      {hasOther && <InlineMessage kind="info">Lo que no es en efectivo se devuelve en la terminal o en el banco. Aquí solo queda registrado.</InlineMessage>}
      <ChipGroup label="Motivos comunes" value={reason} isDisabled={isCancelling} onChange={(text) => { setReason(text); setNeedsReason(false); }}>
        {REASONS.map((text) => <Chip key={text} id={text}>{text}</Chip>)}
      </ChipGroup>
      <TextField
        label="Motivo" value={reason} maxLength={ORDER_LIMITS.cancelReason} isDisabled={isCancelling} error={needsReason ? 'Escribe el motivo.' : undefined}
        onChange={(text) => { setReason(text); setNeedsReason(false); }}
      />
      {error !== null && <InlineMessage kind="error">{error}</InlineMessage>}
    </Dialog>
  );
}
