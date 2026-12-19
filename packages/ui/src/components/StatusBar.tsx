import { Store } from 'lucide-react';
import type { ReactNode } from 'react';
import { Icon } from './Icon';

export interface StatusBarProps {
  readonly branch: string;
  /** `ready`: prendida y conectada. No promete que tenga papel: Windows no lo dice (ADR-015). */
  readonly printer: 'ready' | 'disconnected';
  /** Lugar reservado para el estado de la nube (etapa F). */
  readonly cloud?: ReactNode;
  /** Hora y fecha ya con formato: «2:35 p. m. · dom 13 dic 2026». */
  readonly clock: string;
}

export function StatusBar({ branch, printer, cloud, clock }: StatusBarProps) {
  return (
    <div className="k-statusbar">
      <span className="k-statusbar__item"><Icon icon={Store} small />{branch}</span>
      <span className={`k-statusbar__item k-statusbar__printer--${printer}`}>
        <span aria-hidden className="k-statusbar__dot" />
        {printer === 'ready' ? 'Impresora conectada' : 'Impresora desconectada'}
      </span>
      <span className="k-statusbar__cloud">{cloud}</span>
      <span className="k-num k-nowrap">{clock}</span>
    </div>
  );
}
