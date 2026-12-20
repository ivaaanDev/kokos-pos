// «Registrar entrada» y «Registrar salida»: efectivo que entra o sale sin ser una venta. No se edita ni se borra después.

import { useRef, useState } from 'react';
import { CASH_REASON_MAX, formatMXN, OUTFLOW_KINDS, parsePesos, type CashMovementType, type OutflowKind } from '@pos/core';
import { Button, Chip, ChipGroup, Dialog, InlineMessage, TextField, type NoticeInput } from '@pos/ui';
import { call, errorMessage } from '../lib/ipc';
import { movedNotice, OUTFLOW_LABEL } from './cuentas';

export function MovimientoDialog({ type, show, onClose }: {
  readonly type: CashMovementType;
  readonly show: (notice: NoticeInput) => void;
  readonly onClose: () => void;
}) {
  /** El UUID nace al abrir el diálogo y no cambia en los reintentos. */
  const [id] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<OutflowKind>('gasto');
  const [reason, setReason] = useState('');
  const [needs, setNeeds] = useState<{ readonly amount?: string; readonly reason?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [isSending, setSending] = useState(false);
  /** Además del estado: dos toques seguidos no alcanzan a ver el cambio de estado. */
  const sending = useRef(false);
  const isOut = type === 'salida';
  const amountCents = parsePesos(amount);

  const submit = async (): Promise<void> => {
    if (sending.current) return;
    const missing = {
      ...(amountCents === null ? { amount: 'Escribe un importe, por ejemplo 350.' } : amountCents === 0 ? { amount: 'El monto debe ser mayor que $0.00.' } : {}),
      ...(reason.trim() === '' ? { reason: 'Escribe el motivo.' } : {}),
    };
    setNeeds(missing);
    if (amountCents === null || Object.keys(missing).length > 0) return;
    sending.current = true;
    setSending(true);
    setError(null);
    try {
      const base = { id, amountCents, reason: reason.trim() };
      const { drawer } = await (isOut ? call('cash.moveOut', { ...base, kind }) : call('cash.moveIn', base));
      show(movedNotice(type, amountCents, drawer));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setSending(false);
      sending.current = false;
    }
  };

  const verb = isOut ? 'Sacar' : 'Meter';
  return (
    <Dialog
      title={isOut ? 'Registrar salida' : 'Registrar entrada'} isOpen onClose={() => { if (!sending.current) onClose(); }}
      actions={<>
        <Button variant="ghost" isDisabled={isSending} onPress={onClose}>Volver</Button>
        <Button variant="primary" pendingLabel={isSending ? 'Guardando…' : undefined} onPress={() => { void submit(); }}>
          {amountCents ? `${verb} ${formatMXN(amountCents)}` : verb}
        </Button>
      </>}
    >
      <div className="corte-fields">
        <TextField
          label="Monto" value={amount} error={needs.amount} isDisabled={isSending} inputMode="decimal" autoComplete="off" autoFocus
          onChange={(text) => { setAmount(text); setNeeds(({ reason: kept }) => (kept === undefined ? {} : { reason: kept })); }}
        />
        {isOut && (
          <ChipGroup label="Tipo de salida" value={kind} isDisabled={isSending} onChange={(next) => setKind(next as OutflowKind)}>
            {OUTFLOW_KINDS.map((option) => <Chip key={option} id={option}>{OUTFLOW_LABEL[option]}</Chip>)}
          </ChipGroup>
        )}
        <TextField
          label="Motivo" value={reason} error={needs.reason} isDisabled={isSending} maxLength={CASH_REASON_MAX} autoComplete="off"
          onChange={(text) => { setReason(text); setNeeds(({ amount: kept }) => (kept === undefined ? {} : { amount: kept })); }}
        />
        {error !== null && <InlineMessage kind="error">{error}</InlineMessage>}
      </div>
    </Dialog>
  );
}
