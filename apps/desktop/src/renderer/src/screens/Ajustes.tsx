// Ajustes: la entrada a lo que solo cambia un administrador. Cada botón sale con su permiso; quien decide es main.

import { useState } from 'react';
import { can } from '@pos/core';
import type { CurrentOperator } from '@pos/contracts';
import { Button, type NoticeInput } from '@pos/ui';
import { AnticipoMinimo } from './AnticipoMinimo';

export function Ajustes({ operator, version, onOpen, show }: {
  readonly operator: CurrentOperator;
  readonly version: string | null;
  readonly onOpen: (screen: 'usuarios' | 'diagnostico' | 'respaldos') => void;
  readonly show: (notice: NoticeInput) => void;
}) {
  const [isDepositOpen, setDepositOpen] = useState(false);
  return (
    <section className="card" aria-labelledby="ajustes-title">
      <h2 id="ajustes-title" className="k-title">Ajustes</h2>
      <div className="actions">
        {can(operator, 'usuarios.admin') ? <Button onPress={() => onOpen('usuarios')}>Usuarios</Button> : null}
        {can(operator, 'config.admin') ? <Button onPress={() => onOpen('diagnostico')}>Impresora y diagnóstico</Button> : null}
        {can(operator, 'config.admin') ? <Button onPress={() => onOpen('respaldos')}>Respaldos</Button> : null}
        {can(operator, 'config.admin') ? <Button onPress={() => setDepositOpen(true)}>Anticipo mínimo</Button> : null}
      </div>
      {isDepositOpen ? <AnticipoMinimo onClose={() => setDepositOpen(false)} show={show} /> : null}
      {version ? <p className="k-detail">Versión {version}</p> : null}
    </section>
  );
}
