# Estado del proyecto

> Este archivo se pega al inicio de cada sesión junto con `AGENTS.md`. Actualízalo en cada rama de tarea, antes de mezclarla a `develop`.

**Último commit en develop:** A1 · monorepo, herramientas y CI (PR #1)
**Versión en main:** ninguna todavía (la v2 sigue en producción).
**Tarea en curso:** A2 · Caja base desde Mostrador (rama `feat/a2-caja-base`, falta la prueba a mano y la mezcla a `develop`).
**Lanzamiento:** sin fecha; al terminar la etapa G.

## Hecho

- **A0 · Documentos iniciales y ramas:** `main` y `develop` creadas (`develop` por omisión en GitHub). `AGENTS.md`, `CLAUDE.md`, `docs/` (PLAN, ESTADO, DECISIONES, REGLAS-NEGOCIO, TRAMPAS) y `docs/legacy/esquema-v2.sql` (esquema de la v2, solo referencia).
- **A1 · Monorepo, herramientas y CI:** raíz adaptada de Mostrador y cinco workspaces casi vacíos (`apps/desktop`, `apps/monitor`, `packages/core`, `packages/contracts`, `packages/ui`), cada uno con una prueba mínima. `npm run check` en verde en Fedora. `windows.yml` corre `npm ci` y `check`; CI de Windows en verde en el PR #1. `vite` 7.3.8 está fijado en la raíz para que Vitest no use Vite 8. Electron, React, SQLite y el `postinstall` de Electron entran en la A2.
- **A2 · Caja base desde Mostrador:** `apps/desktop` es una caja Electron con lo de Mostrador:
  - **Ventana:** sin menú; devuelve el foco al contenido; Ctrl+R, Ctrl+Shift+R, F5 y el zoom bloqueados; Alt sola y F10 no abren el menú de Windows; si la ventana se cae, se recarga sola.
  - **Arranque y main:** instancia única; permisos de sesión en `false`; `showMessage`; electron-log con tope de 5 MB.
  - **IPC:** contrato `call()` con origen confiable, solo-desarrollo y zod. Sesión y permisos llegan en la A3.
  - **Base:** SQLite con migraciones seguras: respaldo previo, restauración y marca de migración fallida. La migración `0000_inicial` solo crea `settings`.
  - **Pantalla mínima «Koko's POS»** con Diagnóstico (Ctrl+Shift+D). El diálogo nativo también está en el `.exe`; «Forzar caída» solo en desarrollo.
  - **Empaquetado (ADR-009):** `appId mx.kokos.pos`, `executableName KokosPOS`, NSIS por usuario.
  - **Carpeta de datos:** `%APPDATA%\KokosPOS` en Windows; `~/.config/KokosPOS (desarrollo)` en Fedora. La base vive en `datos/caja.db`.
  - **Pruebas:** e2e de humo (abre, sin Node, Ctrl+R/F5 no recargan, segunda instancia, ventana caída). El CI de Windows corre `check`, las e2e y `dist:win`, y sube el `.exe`.

## Siguiente

- A2 → A3 → A4 (ver `docs/PLAN.md`).
- En paralelo, cuando Ivan tenga los datos: C1 (prueba de impresión). Necesita el modelo de las impresoras de cliente y de cocina, cómo se conectan y la versión de Windows de la caja.

## Pendientes del negocio

Ver los **PENDIENTE** de `docs/REGLAS-NEGOCIO.md`. Los que bloquean pronto:
- Roles y permisos de quien toma órdenes (A3).
- Apertura de caja y efectivo contado en el corte (E3).
- Qué imprime cocina al editar una comanda (E2).

## Pendientes técnicos

- **A3:** Diagnóstico (Ctrl+Shift+D) debe pedir permiso de admin cuando existan usuarios. Hoy cualquiera lo abre en la app instalada (solo trae el diálogo nativo de prueba).
- **A2, a mano en Windows con el `.exe` del CI:** foco tras el diálogo nativo, Alt sola y F10 sin menú, instalación sin administrador en `%APPDATA%\KokosPOS`.

## Problemas conocidos

- **Producción (v2) sigue con sus problemas** hasta el lanzamiento (ADR-001): log que crece en la PC de la caja, API de Render sin autenticación, contraseña de la base en el historial del repo viejo y Supabase sin RLS. No se toca; se resuelve al apagar Render y pausar el Supabase viejo (G3).
