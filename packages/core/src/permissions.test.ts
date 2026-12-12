import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  PERMISSIONS,
  can,
  defaultPersonalPermissions,
  forbiddenForPersonal,
  grantableToPersonal,
  isPermission,
  sanitizePersonalPermissions,
} from './index';

describe('catálogo de permisos', () => {
  it('tiene las 18 claves de REGLAS-NEGOCIO', () => {
    expect([...ALL_PERMISSIONS].sort()).toEqual([
      'caja.abrir', 'caja.corte', 'caja.entrada', 'caja.salida', 'caja.verEsperado',
      'catalogo.editar',
      'comanda.cancelar', 'comanda.crear',
      'config.admin',
      'inventario.ajustar', 'inventario.ver',
      'reportes.ver',
      'usuarios.admin',
      'venta.cancelar', 'venta.cobrar', 'venta.metodoPago', 'venta.reimprimir', 'venta.verDelDia',
    ]);
  });

  it('usuarios.admin y config.admin son solo de admin', () => {
    const nunca = ALL_PERMISSIONS.filter((p) => PERMISSIONS[p].personal === 'nunca');
    expect(nunca.sort()).toEqual(['config.admin', 'usuarios.admin']);
    expect(grantableToPersonal()).not.toContain('usuarios.admin');
    expect(grantableToPersonal()).not.toContain('config.admin');
    expect(grantableToPersonal()).toHaveLength(16);
  });

  it('un personal nuevo trae lo de operación de la tabla de REGLAS', () => {
    expect(defaultPersonalPermissions().sort()).toEqual([
      'caja.abrir', 'caja.entrada', 'caja.salida', 'comanda.cancelar', 'comanda.crear', 'venta.cobrar', 'venta.reimprimir',
    ]);
  });

  it('isPermission solo acepta claves del catálogo', () => {
    expect(isPermission('venta.cobrar')).toBe(true);
    for (const value of ['', 'venta', 'VENTA.COBRAR', 'toString', '__proto__', 'admin.usuarios']) expect(isPermission(value)).toBe(false);
  });
});

describe('can()', () => {
  it('el admin puede todo, aunque su lista esté vacía', () => {
    for (const p of ALL_PERMISSIONS) expect(can({ role: 'admin', permissions: [] }, p)).toBe(true);
  });

  it('el personal solo puede lo que tiene marcado', () => {
    const personal = { role: 'personal' as const, permissions: ['venta.cobrar'] };
    expect(can(personal, 'venta.cobrar')).toBe(true);
    expect(can(personal, 'caja.corte')).toBe(false);
  });

  it('ni con la clave en su lista un personal tiene un permiso solo de admin', () => {
    const tramposo = { role: 'personal' as const, permissions: ['usuarios.admin', 'config.admin'] };
    expect(can(tramposo, 'usuarios.admin')).toBe(false);
    expect(can(tramposo, 'config.admin')).toBe(false);
  });

  it('un rol desconocido no puede nada', () => {
    const raro = { role: 'cajero' as never, permissions: ['venta.cobrar'] };
    expect(can(raro, 'venta.cobrar')).toBe(false);
  });
});

describe('limpiar y revisar listas', () => {
  it('sanitize quita desconocidos, los solo-admin y los repetidos', () => {
    expect(sanitizePersonalPermissions(['venta.cobrar', 'venta.cobrar', 'config.admin', 'x.y', 'caja.corte']))
      .toEqual(['venta.cobrar', 'caja.corte']);
  });

  it('forbiddenForPersonal dice qué claves no se pueden dar', () => {
    expect(forbiddenForPersonal(['venta.cobrar', 'usuarios.admin', 'x.y', 'x.y'])).toEqual(['usuarios.admin', 'x.y']);
    expect(forbiddenForPersonal(grantableToPersonal())).toEqual([]);
  });
});
