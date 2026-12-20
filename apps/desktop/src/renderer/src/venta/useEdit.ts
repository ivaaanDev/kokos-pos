// El pedido guardado que se está editando. Como el pedido en curso, la copia buena vive en main: si la ventana se cae, vuelve.
// Va aparte de él: editar una mesa no toca lo que se estaba capturando.

import { useEffect, useState } from 'react';
import type { OrderDetail, UpdatedOrder, UpdateInput } from '@pos/contracts';
import { call, errorMessage } from '../lib/ipc';
import { editOrder, withIds, type EditOrder } from './edicion';
import type { Draft } from './draft';

export interface Editing {
  /** Como estaba guardado al abrirlo. */
  readonly detail: OrderDetail;
  readonly version: string;
  readonly draft: EditOrder;
}

export interface Edit {
  /** false mientras main dice si había una edición a medias. */
  readonly isReady: boolean;
  readonly current: Editing | null;
  readonly isSaving: boolean;
  readonly start: (detail: OrderDetail) => void;
  readonly change: (next: Draft) => void;
  readonly discard: () => void;
  /** Guarda y termina la edición. Si main no lo acepta, lanza, y la edición sigue. */
  readonly save: (extra: Pick<UpdateInput, 'payment' | 'refund'>) => Promise<UpdatedOrder>;
}

export function useEdit(onError: (text: string) => void): Edit {
  const [isReady, setReady] = useState(false);
  const [current, setCurrent] = useState<Editing | null>(null);
  const [isSaving, setSaving] = useState(false);

  useEffect(() => {
    const recover = async (): Promise<void> => {
      const { edit } = await call('sale.get');
      if (!edit) return;
      const detail = await call('orders.get', { id: edit.order.id });
      setCurrent((prev) => prev ?? { detail, version: edit.version, draft: edit.order });
    };
    recover().catch((err: unknown) => onError(errorMessage(err))).finally(() => setReady(true));
  }, [onError]);

  const put = (next: Editing | null): void => {
    setCurrent(next);
    call('sale.keepEdit', next && { version: next.version, order: next.draft }).catch((err: unknown) => onError(errorMessage(err)));
  };

  return {
    isReady, current, isSaving,
    start: (detail) => put({ detail, version: detail.version, draft: editOrder(detail.order) }),
    change: (next) => { if (current && !isSaving) put({ ...current, draft: withIds(next) }); },
    discard: () => { if (!isSaving) put(null); },
    save: async (extra) => {
      if (!current || isSaving) throw new Error('No hay ningún cambio que guardar.');
      setSaving(true);
      try {
        const updated = await call('orders.update', { version: current.version, order: current.draft, ...extra });
        setCurrent(null); // main ya soltó su copia
        return updated;
      } finally {
        setSaving(false);
      }
    },
  };
}
