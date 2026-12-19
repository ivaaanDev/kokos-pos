import type { ReactNode } from 'react';

export interface SidebarProps {
  readonly logoUrl: string;
  /** Nombre del negocio, para el lector de pantalla. */
  readonly logoLabel: string;
  /** Las pestañas (`NavTab`) que permite el usuario. */
  readonly children: ReactNode;
  /** Abajo: el menú del usuario. */
  readonly footer?: ReactNode;
}

export function Sidebar({ logoUrl, logoLabel, children, footer }: SidebarProps) {
  return (
    <div className="k-sidebar">
      <img className="k-sidebar__logo" src={logoUrl} alt={logoLabel} width={64} height={64} />
      <nav className="k-sidebar__tabs" aria-label="Pantallas">{children}</nav>
      {footer}
    </div>
  );
}
