// Ajustes → «Anticipo mínimo» de los encargos (solo con `config.admin`). Por debajo, la caja avisa y deja cobrar.

import { useEffect, useState } from 'react';
import { formatMXN, parsePesos } from '@pos/core';
import { Button, Dialog, TextField, type NoticeInput } from '@pos/ui';
import { call, errorMessage } from '../lib/ipc';

export function AnticipoMinimo({ onClose, show }: { readonly onClose: () => void; readonly show: (notice: NoticeInput) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);
  const [isSaving, setSaving] = useState(false);

  useEffect(() => {
    call('sale.minDeposit').then(({ cents }) => setText(formatMXN(cents)), (err: unknown) => { show({ kind: 'error', text: errorMessage(err) }); onClose(); });
    // Solo al abrir: `onClose` es otra función en cada dibujo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (): Promise<void> => {
    const cents = parsePesos(text ?? '');
    if (cents === null) return setError('Escribe un importe, por ejemplo 100.');
    setSaving(true);
    try {
      const saved = await call('sale.setMinDeposit', { cents });
      show({ kind: 'success', text: saved.cents === 0 ? 'Los encargos ya no llevan anticipo mínimo.' : `Anticipo mínimo: ${formatMXN(saved.cents)}.` });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  if (text === null) return null;
  return (
    <Dialog
      title="Anticipo mínimo" isOpen onClose={onClose}
      actions={<>
        <Button variant="ghost" onPress={onClose}>Volver</Button>
        <Button variant="primary" pendingLabel={isSaving ? 'Guardando…' : undefined} onPress={() => { void save(); }}>Guardar</Button>
      </>}
    >
      <TextField
        label="Mínimo de un encargo" hint="Con menos, la caja avisa y deja cobrar. Con $0.00 no avisa." value={text} error={error}
        inputMode="decimal" autoComplete="off" autoFocus selectOnFocus onChange={(value) => { setText(value); setError(undefined); }}
      />
    </Dialog>
  );
}
