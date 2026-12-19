import { Store } from 'lucide-react';
import type { ReactNode } from 'react';
import { Icon } from './Icon';

/** Los mismos nombres que `PrinterState` del contrato. */
export type PrinterLink = 'unconfigured' | 'checking' | 'ready' | 'disconnected';

const PRINTER: Readonly<Record<PrinterLink, string>> = {
  unconfigured: 'Impresora sin elegir',
  checking: 'Revisando la impresora…',
  ready: 'Impresora conectada',
  disconnected: 'Impresora desconectada',
};

export interface StatusBarProps {
  readonly branch: string;
  /** `ready`: prendida y conectada. No promete que tenga papel: Windows no lo dice (ADR-015). */
  readonly printer: PrinterLink;
  /** El motivo, si se sabe: «Apagada o desconectada». */
  readonly printerDetail?: string | null;
  /** Lugar reservado para el estado de la nube (etapa F). */
  readonly cloud?: ReactNode;
  /** Hora y fecha ya con formato: «2:35 p. m. · dom 13 dic 2026». */
  readonly clock: ReactNode;
}

export function StatusBar({ branch, printer, printerDetail, cloud, clock }: StatusBarProps) {
  return (
    <div className="k-statusbar">
      <span className="k-statusbar__item"><Icon icon={Store} small />{branch}</span>
      <span className={`k-statusbar__item k-statusbar__printer--${printer}`}>
        <span aria-hidden className="k-statusbar__dot" />
        {printerDetail ? `${PRINTER[printer]} · ${printerDetail}` : PRINTER[printer]}
      </span>
      <span className="k-statusbar__cloud">{cloud}</span>
      <span className="k-num k-nowrap">{clock}</span>
    </div>
  );
}
