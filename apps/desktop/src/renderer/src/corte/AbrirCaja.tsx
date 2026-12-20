// «¿Con cuánto efectivo abres la caja?»: en la pestaña Corte como tarjeta y, al cobrar o devolver con la caja cerrada, como diálogo.

import { useRef, useState } from 'react';
import { can, parsePesos } from '@pos/core';
import type { CurrentOperator } from '@pos/contracts';
import { Button, Card, Dialog, InlineMessage, TextField, type NoticeInput } from '@pos/ui';
import { call, errorMessage } from '../lib/ipc';
import { openedNotice } from './cuentas';

const TITLE = '¿Con cuánto efectivo abres la caja?';
const CLOSED = 'La caja está cerrada';
const ASK = 'Pide a alguien con permiso que la abra.';

interface Props {
  readonly operator: CurrentOperator;
  readonly show: (notice: NoticeInput) => void;
  readonly onOpened: () => void;
}

function useOpening({ show, onOpened }: Props) {
  /** El UUID nace al preguntar y no cambia en los reintentos. */
  const [id] = useState(() => crypto.randomUUID());
  const [text, setText] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [isOpening, setOpening] = useState(false);
  /** Además del estado: dos Enter seguidos no alcanzan a ver el cambio de estado. */
  const opening = useRef(false);

  const submit = async (): Promise<void> => {
    if (opening.current) return;
    const openingCents = parsePesos(text);
    // Vacío no es $0.00: hay que contarlo.
    if (openingCents === null) return setFieldError('Escribe cuánto hay, por ejemplo 500. Si no hay nada, escribe 0.');
    opening.current = true;
    setOpening(true);
    setError(null);
    try {
      const { drawer } = await call('cash.open', { id, openingCents });
      show(openedNotice(openingCents, drawer));
      onOpened();
    } catch (err) {
      setError(errorMessage(err));
      setOpening(false);
      opening.current = false;
    }
  };

  const fields = (
    <div className="corte-fields">
      <p className="corte-fields__hint">Cuenta lo que hay en el cajón. Puede ser $0.00.</p>
      <TextField
        label="Fondo inicial" value={text} error={fieldError} isDisabled={isOpening} inputMode="decimal" autoComplete="off" autoFocus
        onChange={(value) => { setText(value); setFieldError(undefined); }}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.repeat) void submit(); }}
      />
      {error !== null && <InlineMessage kind="error">{error}</InlineMessage>}
    </div>
  );
  const button = <Button variant="primary" pendingLabel={isOpening ? 'Abriendo…' : undefined} onPress={() => { void submit(); }}>Abrir caja</Button>;
  return { fields, button, opening };
}

export function AbrirCajaCard(props: Props) {
  const { fields, button } = useOpening(props);
  return (
    <div className="corte-open">
      {can(props.operator, 'caja.abrir') ? <Card title={TITLE}>{fields}{button}</Card> : <Card title={CLOSED}><p>{ASK}</p></Card>}
    </div>
  );
}

export function AbrirCajaDialog({ onClose, ...props }: Props & { readonly onClose: () => void }) {
  const { fields, button, opening } = useOpening(props);
  const close = (): void => { if (!opening.current) onClose(); };
  const back = <Button variant="ghost" onPress={close}>Volver</Button>;
  if (!can(props.operator, 'caja.abrir')) return <Dialog title={CLOSED} isOpen onClose={close} actions={back}><p>{ASK}</p></Dialog>;
  return <Dialog title={TITLE} isOpen onClose={close} actions={<>{back}{button}</>}>{fields}</Dialog>;
}
