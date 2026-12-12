// Catálogo de permisos de Koko's (REGLAS-NEGOCIO, «Usuarios y permisos»). Es la única fuente.
// El admin puede todo y no se le puede quitar nada. Al personal se le marcan los permisos uno por uno,
// excepto los marcados 'nunca': esos son solo de admin, aunque alguien los mande por IPC o edite la base.

export type Role = 'admin' | 'personal';

export const ROLES = ['admin', 'personal'] as const satisfies readonly Role[];

type PersonalRule = 'configurable' | 'nunca';

export type PermissionGroup = 'Comanda' | 'Venta' | 'Caja' | 'Reportes' | 'Catálogo' | 'Inventario' | 'Administración';

interface PermissionDef {
  readonly label: string;
  readonly group: PermissionGroup;
  readonly personal: PersonalRule;
  /** Marcado al dar de alta a un personal. */
  readonly defaultForPersonal?: true;
}

export const PERMISSIONS = {
  'comanda.crear': { label: 'Tomar órdenes en la caja o el monitor', group: 'Comanda', personal: 'configurable', defaultForPersonal: true },
  'comanda.cancelar': { label: 'Cancelar una comanda abierta', group: 'Comanda', personal: 'configurable', defaultForPersonal: true },

  'venta.cobrar': { label: 'Cobrar', group: 'Venta', personal: 'configurable', defaultForPersonal: true },
  'venta.reimprimir': { label: 'Reimprimir ticket u orden de cocina', group: 'Venta', personal: 'configurable', defaultForPersonal: true },
  'venta.verDelDia': { label: 'Ver las ventas del día con sus totales', group: 'Venta', personal: 'configurable' },
  'venta.cancelar': { label: 'Cancelar una venta ya cobrada', group: 'Venta', personal: 'configurable' },
  'venta.metodoPago': { label: 'Corregir el método de pago', group: 'Venta', personal: 'configurable' },

  'caja.abrir': { label: 'Abrir la caja', group: 'Caja', personal: 'configurable', defaultForPersonal: true },
  'caja.entrada': { label: 'Meter efectivo con motivo', group: 'Caja', personal: 'configurable', defaultForPersonal: true },
  'caja.salida': { label: 'Sacar efectivo con motivo (gastos, sueldos)', group: 'Caja', personal: 'configurable', defaultForPersonal: true },
  'caja.corte': { label: 'Cerrar el corte con el efectivo contado', group: 'Caja', personal: 'configurable' },
  'caja.verEsperado': { label: 'Ver lo esperado y la diferencia del corte', group: 'Caja', personal: 'configurable' },

  'reportes.ver': { label: 'Ver estadísticas por sucursal y del negocio', group: 'Reportes', personal: 'configurable' },

  'catalogo.editar': { label: 'Editar productos, precios, modificadores y zonas', group: 'Catálogo', personal: 'configurable' },

  'inventario.ver': { label: 'Ver el inventario', group: 'Inventario', personal: 'configurable' },
  'inventario.ajustar': { label: 'Ajustar el inventario', group: 'Inventario', personal: 'configurable' },

  // Solo admin: con `usuarios.admin` un personal podría crear un admin; `config.admin` incluye Diagnóstico.
  'usuarios.admin': { label: 'Usuarios y permisos', group: 'Administración', personal: 'nunca' },
  'config.admin': { label: 'Impresoras, sucursales, nube, respaldos y Diagnóstico', group: 'Administración', personal: 'nunca' },
} as const satisfies Record<string, PermissionDef>;

export type Permission = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const isPermission = (value: string): value is Permission => Object.hasOwn(PERMISSIONS, value);

const isGrantable = (value: string): value is Permission => isPermission(value) && PERMISSIONS[value].personal === 'configurable';

export interface PermissionHolder {
  readonly role: Role;
  /** Permisos marcados por el admin (solo aplica al personal). */
  readonly permissions: readonly string[];
}

export function can(holder: PermissionHolder, permission: Permission): boolean {
  if (holder.role === 'admin') return true;
  if (holder.role !== 'personal') return false;
  if (PERMISSIONS[permission].personal === 'nunca') return false;
  return holder.permissions.includes(permission);
}

/** Permisos que la pantalla de usuarios muestra como casillas para un personal, en el orden del catálogo. */
export const grantableToPersonal = (): Permission[] => ALL_PERMISSIONS.filter(isGrantable);

/** Limpia una lista leída de la base: quita desconocidos, los «nunca» y los repetidos. */
export const sanitizePersonalPermissions = (list: readonly string[]): Permission[] => [...new Set(list.filter(isGrantable))];

/** Lo que no se le puede dar a un personal: claves desconocidas o solo de admin. Main rechaza la petición si hay alguna. */
export const forbiddenForPersonal = (list: readonly string[]): string[] => [...new Set(list.filter((p) => !isGrantable(p)))];

export const defaultPersonalPermissions = (): Permission[] =>
  ALL_PERMISSIONS.filter((p) => isGrantable(p) && 'defaultForPersonal' in PERMISSIONS[p]);
