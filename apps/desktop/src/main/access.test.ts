// De Mostrador (access.test.ts), con el catálogo de Koko's.
import { describe, expect, it } from 'vitest';
import type { CurrentOperator } from '@pos/contracts';
import { checkAccess as check, type AccessSpec } from './access';

const op = (patch: Partial<CurrentOperator> = {}): CurrentOperator => ({
  id: 'u1', name: 'Ana', role: 'personal', permissions: [], mustChangePassword: false, ...patch,
});

/** Con sucursal: el estado normal de una caja. */
const checkAccess = (spec: AccessSpec, operator: CurrentOperator | null) => check(spec, operator, true);

describe('acceso a los canales', () => {
  it('sin sesión, un canal normal responde SIN_SESION y uno público pasa', () => {
    expect(checkAccess({}, null)).toMatchObject({ ok: false, code: 'SIN_SESION' });
    expect(checkAccess({ permission: 'config.admin' }, null)).toMatchObject({ ok: false, code: 'SIN_SESION' });
    expect(checkAccess({ auth: 'publico' }, null)).toEqual({ ok: true });
  });

  it('con la contraseña pendiente, main rechaza cualquier canal con sesión menos cambiar contraseña y cerrar sesión', () => {
    const must = op({ mustChangePassword: true });
    for (const spec of [{}, { permission: 'venta.cobrar' as const }, { permission: 'usuarios.admin' as const }, { auth: 'sesion' as const }]) {
      expect(checkAccess(spec, must)).toMatchObject({ ok: false, code: 'DEBE_CAMBIAR_CONTRASENA' });
    }
    expect(checkAccess({ allowWhileMustChange: true }, must)).toEqual({ ok: true });
  });

  it('los canales públicos siguen respondiendo aunque haya que cambiar la contraseña', () => {
    expect(checkAccess({ auth: 'publico' }, op({ mustChangePassword: true }))).toEqual({ ok: true });
  });

  it('con la contraseña pendiente ni un admin entra a usuarios', () => {
    const admin = op({ role: 'admin', mustChangePassword: true });
    expect(checkAccess({ permission: 'usuarios.admin' }, admin)).toMatchObject({ ok: false, code: 'DEBE_CAMBIAR_CONTRASENA' });
  });

  it('el permiso lo decide el catálogo: un personal no entra a usuarios ni a Diagnóstico, aunque tenga la clave', () => {
    const personal = op({ permissions: ['usuarios.admin', 'config.admin', 'venta.cobrar'] });
    expect(checkAccess({ permission: 'usuarios.admin' }, personal)).toMatchObject({ ok: false, code: 'SIN_PERMISO', denied: 'usuarios.admin' });
    expect(checkAccess({ permission: 'config.admin' }, personal)).toMatchObject({ ok: false, code: 'SIN_PERMISO', denied: 'config.admin' });
    expect(checkAccess({ permission: 'venta.cobrar' }, personal)).toEqual({ ok: true });
  });

  it('un permiso configurable sin marcar no pasa', () => {
    expect(checkAccess({ permission: 'caja.corte' }, op())).toMatchObject({ ok: false, code: 'SIN_PERMISO', denied: 'caja.corte' });
  });

  it('el admin puede todo', () => {
    const admin = op({ role: 'admin' });
    for (const permission of ['usuarios.admin', 'config.admin', 'caja.corte'] as const) {
      expect(checkAccess({ permission }, admin)).toEqual({ ok: true });
    }
  });

  it('sin sucursal se rechaza todo, también lo público y al admin, salvo lo que lo declara', () => {
    const none = { ok: false, code: 'CONFLICTO', message: 'La caja no tiene sucursal.' };
    const admin = op({ role: 'admin' });
    for (const spec of [{}, { auth: 'publico' as const }, { permission: 'config.admin' as const }, { allowWhileMustChange: true }]) {
      expect(check(spec, null, false)).toEqual(none);
      expect(check(spec, admin, false)).toEqual(none);
    }
    expect(check({ auth: 'publico', allowWithoutBranch: true }, null, false)).toEqual({ ok: true });
    // Declararlo no salta la sesión.
    expect(check({ allowWithoutBranch: true }, null, false)).toMatchObject({ ok: false, code: 'SIN_SESION' });
  });
});
