// Ajustes: la entrada a lo que solo cambia un administrador. Cada botón sale con su permiso; quien decide es main.

import { can } from '@pos/core';
import type { CurrentOperator } from '@pos/contracts';
import { Button } from '@pos/ui';

export function Ajustes({ operator, version, onOpen }: {
  readonly operator: CurrentOperator;
  readonly version: string | null;
  readonly onOpen: (screen: 'usuarios' | 'diagnostico' | 'respaldos') => void;
}) {
  return (
    <section className="card" aria-labelledby="ajustes-title">
      <h2 id="ajustes-title" className="k-title">Ajustes</h2>
      <div className="actions">
        {can(operator, 'usuarios.admin') ? <Button onPress={() => onOpen('usuarios')}>Usuarios</Button> : null}
        {can(operator, 'config.admin') ? <Button onPress={() => onOpen('diagnostico')}>Impresora y diagnóstico</Button> : null}
        {can(operator, 'config.admin') ? <Button onPress={() => onOpen('respaldos')}>Respaldos</Button> : null}
      </div>
      {version ? <p className="k-detail">Versión {version}</p> : null}
    </section>
  );
}
