// «Cortes anteriores» (solo con `caja.verEsperado`): los últimos, leídos de su foto, con su detalle y «Reimprimir».

import { useEffect, useState } from 'react';
import { formatMXN, formatShortDate, type ClosedCutView } from '@pos/core';
import type { ClosedCashSummary } from '@pos/contracts';
import { Button, Card, CatalogRow, Dialog, type NoticeInput } from '@pos/ui';
import { call } from '../lib/ipc';
import { closedRow, differenceText } from './cuentas';
import { Line, Movements, Sums } from './Tarjetas';

export function CortesAnteriores({ show, onError, onBack }: {
  readonly show: (notice: NoticeInput) => void;
  /** Estable entre dibujos. */
  readonly onError: (err: unknown) => void;
  readonly onBack: () => void;
}) {
  const [cuts, setCuts] = useState<readonly ClosedCashSummary[] | null>(null);
  const [open, setOpen] = useState<{ readonly cut: ClosedCashSummary; readonly view: ClosedCutView } | null>(null);
  const [isPrinting, setPrinting] = useState(false);

  useEffect(() => { call('cash.history').then(setCuts, onError); }, [onError]);

  const reprint = async (id: string): Promise<void> => {
    setPrinting(true);
    try {
      const { papers } = await call('cash.reprint', { id });
      show(papers === 'queued'
        ? { kind: 'success', text: 'Se mandó a imprimir el corte.' }
        : { kind: 'warning', text: papers === 'unconfigured' ? 'No hay impresora elegida: el corte no salió.' : 'La impresora falló: el corte no salió.' });
    } catch (err) {
      onError(err);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="corte-page">
      <div className="corte">
        <header className="corte__header">
          <div className="k-stack"><h2 className="k-section">Cortes anteriores</h2></div>
          <Button onPress={onBack}>Volver</Button>
        </header>
        {cuts === null && <p>Cargando…</p>}
        {cuts?.length === 0 && <p className="corte-muted">Todavía no hay ninguno. Salen aquí al cerrar el corte.</p>}
        {cuts !== null && cuts.length > 0 && (
          <div className="corte-history">
            {cuts.map((cut) => (
              <CatalogRow key={cut.id} {...closedRow(cut)} onPress={() => { call('cash.historyDetail', { id: cut.id }).then((view) => setOpen({ cut, view }), onError); }} />
            ))}
          </div>
        )}
      </div>
      {open && (
        <Dialog
          title={`Corte del ${closedRow(open.cut).name}`} wide isOpen onClose={() => setOpen(null)}
          actions={<>
            <Button variant="ghost" onPress={() => setOpen(null)}>Volver</Button>
            <Button pendingLabel={isPrinting ? 'Mandando…' : undefined} onPress={() => { void reprint(open.cut.id); }}>Reimprimir</Button>
          </>}
        >
          <Detail view={open.view} />
        </Dialog>
      )}
    </div>
  );
}

function Detail({ view: { openedByName, closedByName, openedAt, closedAt, cut, countedCents, differenceCents, receivables } }: { readonly view: ClosedCutView }) {
  return (
    <div className="corte">
      <p className="corte-muted">{`Abrió ${openedByName || 'alguien'} · Cerró ${closedByName || 'alguien'}`}</p>
      <Card title="Efectivo contado">
        <Line label="Contado" amount={formatMXN(countedCents)} />
        {differenceCents !== null && <Line label="Diferencia" amount={differenceText(differenceCents)} />}
      </Card>
      {cut && <Sums cut={cut} title="Cobrado" />}
      {receivables.orders && receivables.orders.length > 0 && (
        <Card title="Por cobrar">
          <p className="corte-muted">Lo que faltaba al cerrar. No es ingreso de este corte.</p>
          {receivables.orders.map((o) => (
            <Line key={`${o.createdAt} ${o.folio}`} label={`${o.customerName} · Folio ${o.folio} · ${formatShortDate(o.createdAt, closedAt)}`} amount={formatMXN(o.balanceCents)} />
          ))}
          <Line label="Total" amount={formatMXN(receivables.amountCents ?? 0)} />
        </Card>
      )}
      {cut && <Movements movements={cut.movements} nowIso={openedAt} />}
    </div>
  );
}
