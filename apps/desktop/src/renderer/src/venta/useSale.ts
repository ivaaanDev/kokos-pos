// El pedido en curso y sus avisos. La copia buena vive en main (ADR-004): cada cambio se le manda, y al abrir se le pide.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { NoticeInput } from '@pos/ui';
import { call, errorMessage } from '../lib/ipc';
import type { CheckoutPayments } from './cobro';
import { chargedNotice, emptyDraft, savedNotice, type Draft } from './draft';

export interface Sale {
  /** null mientras main contesta. */
  readonly draft: Draft | null;
  /** El último folio guardado antes de abrir esta ventana: si se cayó al guardar, dice si sí quedó. */
  readonly folioBefore: number | null;
  readonly isSaving: boolean;
  readonly change: (next: Draft) => void;
  readonly clear: () => void;
  /** Con `next`, antes toma esos cambios (la mesa que faltaba). */
  readonly save: (next?: Draft) => Promise<void>;
  /** Cobra el pedido en curso. Si main no lo acepta, lanza: el mensaje va dentro del cobro. */
  readonly charge: (payments: CheckoutPayments) => Promise<void>;
  /** El cambio del último cobro en efectivo, hasta que entra el siguiente producto. */
  readonly changeCents: number | null;
  readonly warn: (text: string) => void;
  /** Quita el último aviso de error: ya se atendió. */
  readonly calm: () => void;
}

export function useSale(show: (notice: NoticeInput) => number, dismiss: (id: number) => void): Sale {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [folioBefore, setFolioBefore] = useState<number | null>(null);
  const [isSaving, setSaving] = useState(false);
  const [changeCents, setChangeCents] = useState<number | null>(null);
  /** El aviso que deja de servir al cambiar el pedido: «Deshacer» (pisaría el nuevo) o un error ya atendido. */
  const stale = useRef<number | null>(null);
  /** El de lo último que se guardó: uno nuevo lo reemplaza. */
  const lastSaved = useRef<number | null>(null);

  const drop = useCallback((ref: { current: number | null }): void => {
    if (ref.current !== null) dismiss(ref.current);
    ref.current = null;
  }, [dismiss]);

  const warn = useCallback((text: string): void => {
    drop(stale);
    stale.current = show({ kind: 'error', text });
  }, [drop, show]);

  const calm = useCallback((): void => drop(stale), [drop]);

  useEffect(() => {
    call('sale.get').then(
      ({ draft: kept, lastFolio }) => {
        setDraft((prev) => prev ?? kept ?? emptyDraft());
        setFolioBefore(lastFolio);
      },
      (err: unknown) => warn(errorMessage(err)),
    );
  }, [warn]);

  const put = (next: Draft): void => {
    setDraft(next);
    // Si main no lo guardó, aquí sigue: solo se perdería al caerse la ventana.
    call('sale.keep', next).catch((err: unknown) => warn(errorMessage(err)));
  };

  const change = (next: Draft): void => {
    if (isSaving) return;
    drop(stale);
    if (next.items.length > 0) setChangeCents(null);
    put(next);
  };

  const clear = (): void => {
    if (!draft || isSaving) return;
    drop(stale);
    put(emptyDraft());
    // Mismo UUID: ese pedido nunca se guardó.
    stale.current = show({ kind: 'success', text: 'Pedido vaciado', action: { label: 'Deshacer', onPress: () => { stale.current = null; put(draft); } } });
  };

  const save = async (next: Draft | null = draft): Promise<void> => {
    if (!next || isSaving) return;
    setSaving(true);
    drop(stale);
    if (next !== draft) put(next);
    try {
      const saved = await call('orders.save', next);
      put(emptyDraft());
      drop(lastSaved);
      lastSaved.current = show(savedNotice(next, saved));
    } catch (err) {
      warn(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const charge = async ({ payments, paysInFull, printTicket }: CheckoutPayments): Promise<void> => {
    if (!draft || isSaving) return;
    setSaving(true);
    drop(stale);
    try {
      const charged = await call('orders.charge', { order: draft, payments: [...payments], paysInFull, printTicket });
      put(emptyDraft());
      setChangeCents(charged.changeCents);
      drop(lastSaved);
      lastSaved.current = show(chargedNotice(draft, charged, payments.reduce((sum, p) => sum + p.amountCents, 0)));
    } finally {
      setSaving(false);
    }
  };

  return { draft, folioBefore, isSaving, changeCents, change, clear, save, charge, warn, calm };
}
