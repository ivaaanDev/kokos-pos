# Estado del proyecto

> Este archivo se pega al inicio de cada sesión junto con `AGENTS.md`. Actualízalo en cada rama de tarea, antes de mezclarla a `develop`.

**Último commit en develop:** docs: sucursales, datos maestros y permisos (después de la A2, PR #2)
**Versión en main:** ninguna todavía (la v2 sigue en producción).
**Tarea en curso:** A3 · Usuarios, sesión y permisos.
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
- **A4 (parcial) · Prueba en Windows:** pasaron a mano la instalación sin administrador, los datos en `%APPDATA%\KokosPOS`, el foco tras el diálogo nativo, Alt sola y F10 sin menú, Ctrl+R, F5 y el zoom bloqueados, y la instancia única. Lo que falta está en «Pendientes técnicos».
- **Docs · Sucursales, datos maestros y permisos:**
  - ADR-012: un negocio con varias sucursales, una caja por sucursal.
  - ADR-013: la nube es dueña de los datos maestros y la caja, de su operación.
  - `REGLAS-NEGOCIO.md`: usuarios, roles, catálogo de permisos y sucursales.
  - `PLAN.md`: tareas ajustadas en A3, D, E, F, G, H e I; F3 nueva (datos maestros desde la nube) y G4 nueva (segunda sucursal).

## Siguiente

- A3 → B y C en paralelo cuando haya datos (ver `docs/PLAN.md`).
- C1 (prueba de impresión) en cuanto Ivan tenga el modelo de las impresoras de cliente y de cocina, cómo se conectan y la versión de Windows de la caja. En esa visita se cierra lo que falta de la A4.

## Pendientes del negocio

Ver los **PENDIENTE** de `docs/REGLAS-NEGOCIO.md`. Los que bloquean pronto:
- Apertura de caja con efectivo inicial (E3).
- Qué imprime cocina al editar una comanda (E2).
- Fecha de la segunda sucursal (decide si entra antes o después del lanzamiento; el modelo va preparado en los dos casos).

## Pendientes técnicos

- **A3:** Diagnóstico (Ctrl+Shift+D) debe pedir permiso de admin cuando existan usuarios. Hoy cualquiera lo abre en la app instalada (solo trae el diálogo nativo de prueba).
- **A4, en la visita de la C1, en la PC de la caja con el `.exe` del CI:**
  - Confirmar que «Forzar caída» no aparece en Diagnóstico.
  - Convivencia con la v2 (ADR-009): las carpetas de la v2 no cambian y la v2 sigue funcionando.

## Problemas conocidos

- **Producción (v2) sigue con sus problemas** hasta el lanzamiento (ADR-001): log que crece en la PC de la caja, API de Render sin autenticación, contraseña de la base en el historial del repo viejo y Supabase sin RLS. No se toca; se resuelve al apagar Render y pausar el Supabase viejo (G3).
