// ¿La caja está abierta? Lo que mueve dinero pasa por `whenOpen`: si está cerrada, primero se abre ahí mismo y luego sigue.
// Es para no rebotar a quien cobra: quien decide es main, en cada cobro y en cada reembolso.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CashSessionSummary } from '@pos/contracts';
import { call, onEvent } from '../lib/ipc';

export type WhenOpen = (next: () => void) => void;

export interface Caja {
  /** null: cerrada. undefined mientras main contesta. */
  readonly session: CashSessionSummary | null | undefined;
  /** Se quiso cobrar o devolver con la caja cerrada: hay que preguntar el fondo. */
  readonly isAsking: boolean;
  readonly whenOpen: WhenOpen;
  /** Ya se abrió: sigue con lo que se iba a hacer. */
  readonly opened: () => void;
  readonly cancel: () => void;
}

export function useCaja(onError: (err: unknown) => void): Caja {
  const [session, setSession] = useState<CashSessionSummary | null | undefined>(undefined);
  const [isAsking, setAsking] = useState(false);
  const pending = useRef<(() => void) | null>(null);

  const reload = useCallback(async (): Promise<CashSessionSummary | null> => {
    const current = await call('cash.status');
    setSession(current);
    return current;
  }, []);

  useEffect(() => {
    const load = (): void => { reload().catch(onError); };
    load();
    return onEvent('cash.changed', load);
  }, [reload, onError]);

  return {
    session, isAsking,
    whenOpen: (next) => {
      if (session) return next();
      reload().then((current) => {
        if (current) return next();
        pending.current = next;
        setAsking(true);
      }).catch(onError);
    },
    opened: () => {
      const next = pending.current;
      pending.current = null;
      setAsking(false);
      next?.();
    },
    cancel: () => {
      pending.current = null;
      setAsking(false);
    },
  };
}
