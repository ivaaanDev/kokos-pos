// Respaldos (solo con `config.admin`): cuándo fue el último, en qué carpeta caen y respaldar a mano.
// main decide todo: la ventana no manda rutas. Restaurar se hace a mano, con la app cerrada (docs/ESTADO.md).

import { useEffect, useState } from 'react';
import type { BackupReason, BackupStatus } from '@pos/contracts';
import { formatDate, formatTime } from '@pos/core';
import { Button, Card, type NoticeInput } from '@pos/ui';
import { call, errorMessage, onEvent } from '../lib/ipc';

const REASON: Readonly<Record<BackupReason, string>> = { manual: 'A mano', auto: 'Automático', corte: 'Al cerrar el corte' };

const size = (bytes: number): string =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

type Action = 'backup.now' | 'backup.pickFolder' | 'backup.useDefaultFolder';

/** `show`: los avisos salen en la región del marco, la única de la caja. */
export function Respaldos({ onBack, show }: { onBack: () => void; show: (notice: NoticeInput) => void }) {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);

  useEffect(() => {
    const off = onEvent('backup.changed', setStatus);
    // Si el evento llega antes que la respuesta, gana el evento.
    call('backup.status').then((first) => setStatus((prev) => prev ?? first), (err: unknown) => show({ kind: 'error', text: errorMessage(err) }));
    return off;
  }, [show]);

  const run = async (action: Action) => {
    setBusy(action);
    try {
      const next = await call(action);
      setStatus(next);
      if (action === 'backup.now') show({ kind: 'success', text: 'Respaldo guardado.' });
      else if (next.customFolder !== status?.customFolder) show({ kind: 'success', text: 'Carpeta cambiada. Se usa desde el próximo respaldo.' });
    } catch (err) {
      show({ kind: 'error', text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="backups" aria-labelledby="respaldos-title">
      <div className="actions">
        <h2 id="respaldos-title" className="k-title">Respaldos</h2>
        <Button variant="ghost" onPress={onBack}>Volver</Button>
      </div>
      <p>La caja guarda una copia de sus datos cada día, al abrirse, y cada vez que se cierra el corte. En cada carpeta se quedan las últimas 30.</p>

      <div role="status">
        {status?.warning ? <p className="backup-warning"><strong>Aviso:</strong> {status.warning}</p> : null}
      </div>

      {status ? (
        <>
          <Card title="Último respaldo">
            {status.last ? (
              <div className="k-stack">
                <strong>{formatDate(status.last.createdAt)}, {formatTime(status.last.createdAt)}</strong>
                <span className="k-detail">{REASON[status.last.reason]} · {size(status.last.bytes)}</span>
              </div>
            ) : <p>Todavía no hay ninguno.</p>}
            <div className="actions">
              <Button
                variant="primary" isDisabled={busy !== null && busy !== 'backup.now'}
                pendingLabel={busy === 'backup.now' ? 'Respaldando…' : undefined} onPress={() => { void run('backup.now'); }}
              >
                Respaldar ahora
              </Button>
            </div>
          </Card>

          <Card title="Carpeta">
            <p className="path">{status.folder}</p>
            <span className="k-detail">
              {status.customFolder === null
                ? 'Es la carpeta por omisión. Mejor una USB: si falla el disco de esta PC, la copia se salva.'
                : 'Si la carpeta que elegiste no está disponible, se usa la carpeta por omisión.'}
            </span>
            <div className="actions">
              <Button isDisabled={busy !== null} onPress={() => { void run('backup.pickFolder'); }}>Cambiar carpeta</Button>
              {status.customFolder === null ? null : (
                <Button isDisabled={busy !== null} onPress={() => { void run('backup.useDefaultFolder'); }}>Usar la carpeta por omisión</Button>
              )}
            </div>
          </Card>
        </>
      ) : <p>Cargando…</p>}
    </section>
  );
}
