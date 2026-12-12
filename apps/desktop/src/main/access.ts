// Regla de acceso de cada canal IPC, sin Electron para poder probarla sola. Copiado de Mostrador (access.ts).
// Orden: sucursal → sesión → cambio de contraseña pendiente → permiso. La ventana nunca decide nada de esto.

import { can, type Permission } from '@pos/core';
import type { CurrentOperator, ErrorCode } from '@pos/contracts';
import { NO_BRANCH_MESSAGE } from './services/station';

export interface AccessSpec {
  /** 'publico': no requiere sesión (configuración inicial e inicio de sesión). Por omisión, todo canal pide sesión. */
  readonly auth?: 'publico' | 'sesion';
  readonly permission?: Permission;
  /** Se atiende aunque el usuario deba cambiar su contraseña (solo `auth.changePassword` y `auth.logout`). */
  readonly allowWhileMustChange?: boolean;
  /** Se atiende aunque la caja no tenga sucursal (solo `app.info`, `setup.status` y `setup.createBranch`). */
  readonly allowWithoutBranch?: boolean;
}

export type AccessResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: ErrorCode; readonly message: string; readonly denied?: Permission };

export function checkAccess(spec: AccessSpec, operator: CurrentOperator | null, hasBranch: boolean): AccessResult {
  if (!hasBranch && !spec.allowWithoutBranch) return { ok: false, code: 'CONFLICTO', message: NO_BRANCH_MESSAGE };
  const isPublic = spec.auth === 'publico';
  if (!isPublic && !operator) return { ok: false, code: 'SIN_SESION', message: 'Inicia sesión para continuar.' };
  if (!isPublic && operator?.mustChangePassword && !spec.allowWhileMustChange) {
    return { ok: false, code: 'DEBE_CAMBIAR_CONTRASENA', message: 'Antes de continuar, cambia tu contraseña.' };
  }
  if (spec.permission && (!operator || !can(operator, spec.permission))) {
    return { ok: false, code: 'SIN_PERMISO', message: 'Tu usuario no tiene permiso para hacer esto.', denied: spec.permission };
  }
  return { ok: true };
}
