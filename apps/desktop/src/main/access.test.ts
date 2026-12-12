// De Mostrador (access.test.ts), con el catálogo de Koko's.
import { describe, expect, it } from 'vitest';
import type { CurrentOperator } from '@pos/contracts';
import { checkAccess } from './access';

const op = (patch: Partial<CurrentOperator> = {}): CurrentOperator => ({
  id: 'u1', name: 'Ana', role: 'personal', permissions: [], mustChangePassword: false, ...patch,
});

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
});
