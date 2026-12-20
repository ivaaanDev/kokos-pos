// Los pedidos abiertos y el que se está viendo. Se leen juntos, para que la lista y el detalle digan lo mismo, y otra vez
// cada vez que main avisa que cambió un pedido o que salió su orden de cocina.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { OrderDetail, OrderSummary } from '@pos/contracts';
import { call, onEvent } from '../lib/ipc';

export interface OpenOrders {
  /** null mientras main contesta. */
  readonly orders: readonly OrderSummary[] | null;
  readonly selectedId: string | null;
  /** El elegido, si sigue abierto. */
  readonly detail: OrderDetail | null;
  readonly select: (id: string | null) => void;
  /** Vuelve a leer todo, porque main no aceptó algo. Responde si el elegido sigue abierto. */
  readonly reload: () => Promise<boolean>;
}

/** `initialId`: el que se ve al entrar, por ejemplo el que se acaba de editar. */
export function useComandas(onError: (err: unknown) => void, initialId: string | null = null): OpenOrders {
  const [data, setData] = useState<{ readonly orders: readonly OrderSummary[]; readonly detail: OrderDetail | null } | null>(null);
  const [selectedId, select] = useState<string | null>(initialId);
  /** Solo cuenta la última lectura: una anterior puede contestar después. */
  const latest = useRef(0);

  const reload = useCallback(async (): Promise<boolean> => {
    const turn = ++latest.current;
    const [orders, detail] = await Promise.all([call('orders.list'), selectedId === null ? null : call('orders.get', { id: selectedId })]);
    if (turn === latest.current) setData({ orders, detail });
    return orders.some((o) => o.id === selectedId);
  }, [selectedId]);

  useEffect(() => {
    const load = (): void => { reload().catch(onError); };
    load();
    return onEvent('orders.changed', load);
  }, [reload, onError]);

  const detail = data?.detail ?? null;
  const isOpen = detail !== null && detail.order.id === selectedId && (data?.orders.some((o) => o.id === selectedId) ?? false);
  return { orders: data?.orders ?? null, selectedId, detail: isOpen ? detail : null, select, reload };
}
