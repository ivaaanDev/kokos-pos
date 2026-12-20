// «Cobrar pedido»: uno o varios pagos que se registran juntos. Se cobra desde el teclado: escribir con cuánto pagó y Enter.

import { useRef, useState } from 'react';
import { formatDate, formatMXN, formatTime } from '@pos/core';
import { AddedPayment, Button, Checkbox, Chip, ChipGroup, Dialog, InlineMessage, PaymentMethod, paymentMethodOption, Plus, TextField } from '@pos/ui';
import { errorMessage } from '../lib/ipc';
import {
  addPayment, afterRejection, canAddMore, changeOf, checkoutView, needsLowerAmount, quickCash, removePayment, setCapture, startCheckout, tidyFields,
  type Capture, type Checkout, type CheckoutPayments, type CheckoutView, type SummaryLabel,
} from './cobro';

const ALL = 'todo';
const EXACT = 'exacto';

const label = (id: SummaryLabel): string => (id === 'cash' || id === 'card' || id === 'transfer' ? paymentMethodOption(id).label : id);

/** Lo que cambia al cobrar el saldo de un pedido ya guardado. */
export interface SavedCheckout {
  readonly paidCents: number;
  /** En un encargo: si ya es su día y si cocina ya tiene su orden. En los demás, null. */
  readonly delivery: { readonly isDue: boolean; readonly inKitchen: boolean } | null;
}

export function CobroDialog({ title = 'Cobrar pedido', totalCents, scheduledFor, minDepositCents, saved = null, onClose, onCharge }: {
  readonly title?: string;
  /** Para mostrar: el total o, en un pedido guardado, lo que resta. main calcula el suyo y, si no es el mismo, no cobra. */
  readonly totalCents: number;
  readonly scheduledFor: string | null;
  readonly minDepositCents: number;
  /** null: un pedido nuevo. */
  readonly saved?: SavedCheckout | null;
  readonly onClose: () => void;
  /** Lanza si main no lo aceptó. */
  readonly onCharge: (payments: CheckoutPayments, options: { readonly markDelivered: boolean }) => Promise<void>;
}) {
  const [checkout, setCheckout] = useState<Checkout>(() => startCheckout());
  const [printTicket, setPrintTicket] = useState(true);
  const [wantsDelivered, setWantsDelivered] = useState(saved?.delivery?.isDue ?? false);
  const [needsLower, setNeedsLower] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCharging, setCharging] = useState(false);
  /** Además del estado: dos Enter seguidos no alcanzan a ver el cambio de estado. */
  const charging = useRef(false);
  /** Sube con cada rechazo: el campo se monta otra vez y recupera el foco, con su texto seleccionado. */
  const [attempt, setAttempt] = useState(0);

  const isScheduled = scheduledFor !== null;
  const paidCents = saved?.paidCents ?? 0;
  const viewOf = (current: Checkout): CheckoutView => checkoutView(current, { totalCents, paidCents, isScheduled, minDepositCents });
  const view = viewOf(checkout);
  const { capture, added } = checkout;
  const isCash = capture.method === 'cash';
  const isCovered = view.remainingCents <= 0;
  const markDelivered = wantsDelivered && view.paysInFull;

  // Siempre sobre el estado vigente: al tocar otro método, el campo pierde el foco después del cambio, y con el `checkout`
  // de este dibujo lo desharía.
  const change = (next: (current: Checkout) => Checkout): void => {
    if (charging.current) return;
    setNeedsLower(false);
    setError(null);
    setCheckout(next);
  };
  const capturing = (patch: Partial<Omit<Capture, 'id'>>): void => change((current) => setCapture(current, patch));
  const tidy = (): void => { if (!charging.current) setCheckout((current) => tidyFields(current, viewOf(current))); };

  const charge = async (): Promise<void> => {
    if (charging.current || view.payments === null) return;
    charging.current = true;
    setCharging(true);
    setError(null);
    try {
      await onCharge({ payments: [...view.payments], paysInFull: view.paysInFull, printTicket }, { markDelivered });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setCheckout((current) => afterRejection(current, view));
      setAttempt((n) => n + 1);
      setCharging(false);
      charging.current = false;
    }
  };

  const addAnother = (): void => {
    if (needsLowerAmount(view)) setNeedsLower(true);
    else change((current) => addPayment(current, viewOf(current)));
  };

  // En un encargo se elige cuánto deja; en los demás, o si ya solo falta liquidarlo, con qué billete paga.
  const picksAmount = isScheduled && paidCents === 0 && !saved?.delivery?.isDue;
  const minimum = Math.min(minDepositCents, totalCents);
  const amountChips = [{ id: ALL, text: 'Todo' }, ...(added.length === 0 && minimum > 0 && minimum < totalCents ? [{ id: String(minimum), text: `Mínimo ${formatMXN(minimum)}` }] : [])];
  const cashChips = [{ id: EXACT, text: 'Exacto' }, ...quickCash(view.amountCents ?? 0).map((cents) => ({ id: String(cents), text: formatMXN(cents) }))];
  const chips = picksAmount ? amountChips : cashChips;
  const chosen = picksAmount
    ? view.amountCents === view.remainingCents ? ALL : String(view.amountCents)
    : view.receivedCents === view.amountCents ? EXACT : String(view.receivedCents);
  const pickChip = (id: string): void => capturing(picksAmount
    ? { amountText: id === ALL ? null : formatMXN(Number(id)), receivedText: null }
    : { receivedText: id === EXACT ? null : formatMXN(Number(id)) });

  return (
    <Dialog
      title={title} isOpen wide onClose={() => { if (!charging.current) onClose(); }}
      footerStart={<>
        <Checkbox isSelected={printTicket} isDisabled={isCharging} onChange={setPrintTicket}>Imprimir ticket</Checkbox>
        {saved?.delivery && (
          <Checkbox isSelected={markDelivered} isDisabled={isCharging || !view.paysInFull} onChange={setWantsDelivered}>Marcar como entregado</Checkbox>
        )}
      </>}
      actions={<>
        <Button variant="ghost" isDisabled={isCharging} onPress={onClose}>Volver</Button>
        <Button variant="primary" isDisabled={view.payments === null} pendingLabel={isCharging ? 'Cobrando…' : undefined} onPress={() => { void charge(); }}>
          {view.payments === null ? 'Cobrar' : `Cobrar ${formatMXN(view.incomingCents)}`}
        </Button>
      </>}
    >
      <div className="venta-cobro">
        <div className="venta-cobro__capture">
          {added.length > 0 && (
            <div className="venta-cobro__added" role="group" aria-label="Pagos agregados">
              <span className="k-field__label">Pagos agregados</span>
              {added.map((payment) => (
                <AddedPayment
                  key={payment.id} method={payment.method} amount={formatMXN(payment.amountCents)} isDisabled={isCharging}
                  detail={payment.receivedCents === undefined ? undefined : `Pagó con ${formatMXN(payment.receivedCents)} · cambio ${formatMXN(changeOf(payment))}`}
                  onRemove={() => change((current) => removePayment(current, payment.id))}
                />
              ))}
            </div>
          )}
          {!isCovered && (
            <>
              <PaymentMethod value={capture.method} isDisabled={isCharging} onChange={(method) => capturing({ method, receivedText: null })} />
              <div className="venta-cobro__amounts">
                <div className="venta-cobro__fields">
                  <TextField
                    key={`monto-${capture.id}-${isCash ? 'efectivo' : attempt}`} label="Monto a cobrar" inputMode="decimal" autoComplete="off" selectOnFocus
                    autoFocus={!isCash && (added.length > 0 || attempt > 0)} value={view.amountField} isDisabled={isCharging}
                    error={needsLower ? 'Primero baja el monto de este pago.' : view.amountError}
                    onChange={(amountText) => capturing({ amountText })} onBlur={tidy}
                  />
                  {isCash && (
                    <TextField
                      key={`pago-${capture.id}-${attempt}`} label="Pagó con" inputMode="decimal" autoComplete="off" selectOnFocus autoFocus
                      value={view.receivedField} isDisabled={isCharging} error={view.receivedError}
                      onChange={(receivedText) => capturing({ receivedText })} onBlur={tidy}
                      onKeyDown={(event) => { if (event.key === 'Enter' && !event.repeat) void charge(); }}
                    />
                  )}
                </div>
                {(picksAmount || isCash) && (
                  <ChipGroup label="Montos rápidos" value={chosen} isDisabled={isCharging} onChange={pickChip}>
                    {chips.map(({ id, text }) => <Chip key={id} id={id}>{text}</Chip>)}
                  </ChipGroup>
                )}
              </div>
              {canAddMore(checkout) && !(added.length > 0 && view.paysInFull) && (
                <Button icon={Plus} isDisabled={isCharging} onPress={addAnother}>Agregar otro pago</Button>
              )}
            </>
          )}
          {view.remainingCents < 0 && <InlineMessage kind="error">{view.amountError ?? ''}</InlineMessage>}
          {view.isBelowMin && <InlineMessage kind="warning">{`Menos del mínimo de ${formatMXN(minimum)}. Puedes cobrarlo; queda registrado.`}</InlineMessage>}
          {markDelivered && saved?.delivery?.inKitchen === false && (
            <InlineMessage kind="warning">Todavía no se manda a cocina. Si lo marcas como entregado, sale de la lista.</InlineMessage>
          )}
          {error !== null && <InlineMessage kind="error">{error}</InlineMessage>}
        </div>

        <section className="venta-cobro__summary" aria-label="Resumen">
          <div className="venta-cobro__figure">
            <span>{paidCents > 0 ? 'Resta' : 'Total'}</span>
            <output className="k-total">{formatMXN(totalCents)}</output>
            {paidCents > 0 && <span className="k-detail k-num">{`Total ${formatMXN(paidCents + totalCents)} · Ya pagó ${formatMXN(paidCents)}`}</span>}
            {scheduledFor !== null && <span className="k-detail k-num">{`Encargo: ${formatDate(scheduledFor)}, ${formatTime(scheduledFor)}`}</span>}
          </div>
          <hr />
          {view.lines.map((line, index) => (
            <div key={index} className="venta-cobro__row"><span>{label(line.label)}</span><span className="k-amount">{formatMXN(line.cents)}</span></div>
          ))}
          <div className="venta-cobro__figure">
            <span>{label(view.result.label)}</span>
            <output className="k-title">{formatMXN(view.result.cents)}</output>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
