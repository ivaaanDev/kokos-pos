// «Corregir pago»: cómo se pagó en realidad y por qué se registró mal. Solo cambia el registro: no entra ni sale dinero.

import { useRef, useState } from 'react';
import { formatMXN, ORDER_LIMITS, PAYMENT_METHODS, type Payment, type PaymentMethod } from '@pos/core';
import type { CorrectMethodInput, PaymentCash } from '@pos/contracts';
import { Button, Chip, ChipGroup, Dialog, InlineMessage, OptionGroup, paymentMethodOption, TextField } from '@pos/ui';
import { errorMessage } from '../lib/ipc';
import { correctionEffect } from './resumen';

const REASONS = ['Error al capturar', 'Se cobró de otra forma'];

export function CorregirPagoDialog({ payment, cash, nowIso, onClose, onCorrect }: {
  readonly payment: Payment;
  readonly cash: PaymentCash | null;
  readonly nowIso: string;
  readonly onClose: () => void;
  /** Lanza si main no lo aceptó. */
  readonly onCorrect: (input: CorrectMethodInput) => Promise<void>;
}) {
  /** Nace al abrir el diálogo y no cambia en los reintentos: main reconoce la misma petición. */
  const [id] = useState(() => crypto.randomUUID());
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [reason, setReason] = useState('');
  /** Ya se intentó: se señala lo que falta. */
  const [isTried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSending, setSending] = useState(false);
  /** Además del estado: dos toques seguidos no alcanzan a ver el cambio de estado. */
  const sending = useRef(false);

  const confirm = async (): Promise<void> => {
    if (sending.current) return;
    if (method === null || reason.trim() === '') {
      setTried(true);
      return;
    }
    sending.current = true;
    setSending(true);
    setError(null);
    try {
      await onCorrect({ id, paymentId: payment.id, from: payment.method, method, reason: reason.trim() });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setSending(false);
      sending.current = false;
    }
  };

  return (
    <Dialog
      title={`Corregir pago de ${formatMXN(payment.amountCents)}`} isOpen onClose={() => { if (!sending.current) onClose(); }}
      actions={<>
        <Button variant="ghost" isDisabled={isSending} onPress={onClose}>Volver</Button>
        <Button variant="primary" pendingLabel={isSending ? 'Corrigiendo…' : undefined} onPress={() => { void confirm(); }}>Corregir pago</Button>
      </>}
    >
      <p>{`Está registrado como ${paymentMethodOption(payment.method).label}.`}</p>
      <OptionGroup
        label="¿Cómo se pagó?" value={method} error={isTried && method === null ? 'Elige cómo se pagó.' : undefined}
        options={PAYMENT_METHODS.filter((other) => other !== payment.method).map((other) => ({ id: other, name: paymentMethodOption(other).label }))}
        onChange={(next) => { if (!sending.current) setMethod(next as PaymentMethod); }}
      />
      <InlineMessage kind="info">{correctionEffect(payment, method, cash, nowIso)}</InlineMessage>
      <ChipGroup label="Motivos comunes" value={reason} isDisabled={isSending} onChange={setReason}>
        {REASONS.map((text) => <Chip key={text} id={text}>{text}</Chip>)}
      </ChipGroup>
      <TextField
        label="Motivo" value={reason} maxLength={ORDER_LIMITS.cancelReason} isDisabled={isSending} onChange={setReason}
        error={isTried && reason.trim() === '' ? 'Escribe el motivo.' : undefined}
      />
      {error !== null && <InlineMessage kind="error">{error}</InlineMessage>}
    </Dialog>
  );
}
