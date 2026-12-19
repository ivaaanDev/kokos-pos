import { CircleAlert, CircleCheck, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, IconButton } from './Button';
import { Icon } from './Icon';

export interface NoticeInput {
  readonly kind: 'success' | 'warning' | 'error';
  readonly title?: string;
  readonly text: string;
  /** Sin «×»: se quita solo cuando se arregla lo que avisa. */
  readonly isPinned?: boolean;
  /** «Deshacer», sobre todo. Al tocarla, el aviso se cierra. */
  readonly action?: { readonly label: string; readonly onPress: () => void };
}
export interface NoticeItem extends NoticeInput { readonly id: number }

/** Éxito se va solo. Con una acción dura más, para que alcance a tocarse. */
export const SUCCESS_MS = 5_000;
export const SUCCESS_WITH_ACTION_MS = 8_000;

/** Aviso y error se quedan hasta cerrarlos: `null`. */
export const noticeDuration = ({ kind, action }: NoticeInput): number | null => {
  if (kind !== 'success') return null;
  return action ? SUCCESS_WITH_ACTION_MS : SUCCESS_MS;
};

const ICONS: Readonly<Record<NoticeInput['kind'], LucideIcon>> = { success: CircleCheck, warning: TriangleAlert, error: CircleAlert };

export function useNotices() {
  const [notices, setNotices] = useState<readonly NoticeItem[]>([]);
  const nextId = useRef(0);
  const show = useCallback((notice: NoticeInput): number => {
    const id = ++nextId.current;
    setNotices((current) => [...current, { ...notice, id }]);
    return id;
  }, []);
  const dismiss = useCallback((id: number): void => setNotices((current) => current.filter((n) => n.id !== id)), []);
  return { notices, show, dismiss };
}

/**
 * Dónde salen los avisos. Se monta vacía desde el principio: un lector de pantalla solo anuncia lo que entra a una
 * región que ya existía. Nunca toma el foco; si la persona lo metió al tocar un botón, al cerrarse lo devuelve.
 */
export function NoticeRegion({ notices, onDismiss }: { readonly notices: readonly NoticeItem[]; readonly onDismiss: (id: number) => void }) {
  const previousFocus = useRef<HTMLElement | null>(null);
  const returnFocus = useCallback((): void => previousFocus.current?.focus(), []);
  return (
    <div
      role="status" aria-atomic="false" className="k-notices"
      onFocus={(event) => {
        const from = event.relatedTarget;
        if (from instanceof HTMLElement && !event.currentTarget.contains(from)) previousFocus.current = from;
      }}
    >
      {notices.map((notice) => <Notice key={notice.id} notice={notice} onDismiss={onDismiss} returnFocus={returnFocus} />)}
    </div>
  );
}

function Notice({ notice, onDismiss, returnFocus }: {
  readonly notice: NoticeItem;
  readonly onDismiss: (id: number) => void;
  readonly returnFocus: () => void;
}) {
  const { id, kind, title, text, isPinned = false, action } = notice;
  const root = useRef<HTMLDivElement>(null);
  const [isHovered, setHovered] = useState(false);
  const [isFocused, setFocused] = useState(false);
  const duration = noticeDuration(notice);

  // Con el puntero o el foco encima no se va; al salir, el tiempo empieza de nuevo.
  const isPaused = isHovered || isFocused;
  useEffect(() => {
    if (duration === null || isPaused) return;
    const timer = setTimeout(() => onDismiss(id), duration);
    return () => clearTimeout(timer);
  }, [duration, isPaused, id, onDismiss]);

  // Corre justo antes de quitarlo de la página: si el foco estaba aquí, regresa a donde estaba y no se pierde en <body>.
  useLayoutEffect(() => {
    const element = root.current;
    return () => {
      if (element?.contains(document.activeElement)) returnFocus();
    };
  }, [returnFocus]);

  return (
    <div
      ref={root} className={`k-notice k-notice--${kind}`}
      onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
    >
      <Icon icon={ICONS[kind]} className="k-notice__icon" />
      <div className="k-notice__text">
        {title !== undefined && <strong className="k-notice__title">{title}</strong>}
        <p>{text}</p>
      </div>
      {action && <Button onPress={() => { action.onPress(); onDismiss(id); }}>{action.label}</Button>}
      {!isPinned && <IconButton icon={X} label="Cerrar aviso" onPress={() => onDismiss(id)} />}
    </div>
  );
}
