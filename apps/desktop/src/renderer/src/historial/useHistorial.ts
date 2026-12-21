// Lo que se ve en Ventas: un día o una búsqueda, y el pedido elegido. Se leen juntos, para que la lista y el detalle digan lo
// mismo, y otra vez cada vez que main avisa que cambió un pedido o que salió un papel.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { HistoryDay, HistoryOrder, HistorySearch } from '@pos/contracts';
import { call, onEvent } from '../lib/ipc';

type Listed = { readonly day: HistoryDay; readonly found: null } | { readonly day: null; readonly found: HistorySearch & { readonly text: string } };

export interface Historial {
  /** null mientras main contesta por primera vez. */
  readonly listed: Listed | null;
  readonly selectedId: string | null;
  /** El elegido, si está en la lista. */
  readonly detail: HistoryOrder | null;
  readonly select: (id: string | null) => void;
  /** Vuelve a leer todo, porque main no aceptó algo. Responde el elegido como está ahora. */
  readonly reload: () => Promise<HistoryOrder | null>;
}

/** Buscar recorre todos los pedidos (en Fedora, ~0.1 s con 20,000): se hace al dejar de escribir, no con cada tecla. */
const TYPING_MS = 250;

/** Con texto busca en todos los días; sin texto, enseña `date`. */
export function useHistorial(date: string, search: string, onError: (err: unknown) => void): Historial {
  const [data, setData] = useState<{ readonly listed: Listed; readonly detail: HistoryOrder | null } | null>(null);
  const [selectedId, select] = useState<string | null>(null);
  /** Solo cuenta la última lectura: una anterior puede contestar después. */
  const latest = useRef(0);
  const wanted = search.trim();
  const [settled, setSettled] = useState(wanted);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(wanted), TYPING_MS);
    return () => clearTimeout(timer);
  }, [wanted]);
  /** Al borrar, el día vuelve enseguida. */
  const text = wanted === '' ? '' : settled;

  const reload = useCallback(async (): Promise<HistoryOrder | null> => {
    const turn = ++latest.current;
    const [listed, detail] = await Promise.all([
      text === ''
        ? call('history.day', { date }).then((day): Listed => ({ day, found: null }))
        : call('history.search', { text }).then((found): Listed => ({ day: null, found: { ...found, text } })),
      selectedId === null ? null : call('history.order', { id: selectedId }),
    ]);
    if (turn === latest.current) setData({ listed, detail });
    return detail;
  }, [date, text, selectedId]);

  useEffect(() => {
    const load = (): void => { reload().catch(onError); };
    load();
    return onEvent('orders.changed', load);
  }, [reload, onError]);

  const listed = data?.listed ?? null;
  const orders = listed === null ? [] : (listed.day ?? listed.found).orders;
  const detail = data?.detail ?? null;
  const isListed = detail !== null && detail.order.id === selectedId && orders.some((o) => o.id === selectedId);
  return { listed, selectedId, detail: isListed ? detail : null, select, reload };
}
