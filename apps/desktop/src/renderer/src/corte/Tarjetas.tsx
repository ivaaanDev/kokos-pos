// Las cuentas de una caja: las de la abierta y las de un corte anterior se ven igual.

import type { CashCut, CashMovementView } from '@pos/core';
import { Card } from '@pos/ui';
import { collectedRows, drawerRows, movementRows, signed, type Row } from './cuentas';

export const Line = ({ label, amount }: Row) => <div className="corte-row"><span>{label}</span><span className="k-amount">{amount}</span></div>;

function SumCard({ title, rows, totalLabel, total }: { readonly title: string; readonly rows: readonly Row[]; readonly totalLabel: string; readonly total: string }) {
  return (
    <section className="k-card" aria-label={title}>
      <h3 className="k-section">{title}</h3>
      {rows.map((row) => <Line key={row.label} {...row} />)}
      <hr />
      <div className="corte-row corte-row--total"><span>{totalLabel}</span><output className="k-title">{total}</output></div>
    </section>
  );
}

/** `title`: el de lo cobrado, que dice desde cuándo. */
export function Sums({ cut, title }: { readonly cut: CashCut; readonly title: string }) {
  return (
    <div className="corte-sums">
      <SumCard title={title} rows={collectedRows(cut)} totalLabel="Total" total={signed(cut.netCents)} />
      <SumCard title="Efectivo en el cajón" rows={drawerRows(cut)} totalLabel="Esperado" total={signed(cut.expectedCents)} />
    </div>
  );
}

/** `nowIso`: el día contra el que se compara; los movimientos de otro día dicen su fecha. */
export function Movements({ movements, nowIso }: { readonly movements: readonly CashMovementView[]; readonly nowIso: string }) {
  if (movements.length === 0) return null;
  return (
    <Card title="Entradas y salidas">
      <ul className="corte-moves">
        {movementRows(movements, nowIso).map(({ id, name, detail, amount }) => (
          <li key={id} className="corte-row">
            <span className="k-stack"><span className="corte-moves__name">{name}</span><span className="k-detail k-num">{detail}</span></span>
            <span className="k-amount">{amount}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
