# Estado del proyecto

> Este archivo se pega al inicio de cada sesión junto con `AGENTS.md`. Actualízalo en cada rama de tarea, antes de mezclarla a `develop`.

**Último commit en develop:** docs: pagos, encargos y base del diseño (#6). Ya incluye la D1a (#5). Es la base de `DISENO.md`: la B1 **no** está hecha.
**Versión en main:** ninguna todavía (la v2 sigue en producción).
**Tarea en curso:** C1 · Prueba de impresión (rama `feat/c1-impresion`). El código está listo; falta la visita y llenar el ADR-014. No se mezcla hasta entonces.
**Lanzamiento:** sin fecha; al terminar la etapa G.

## Hecho

- **A0 · Documentos iniciales y ramas:** `main` y `develop` creadas (`develop` por omisión en GitHub). `AGENTS.md`, `CLAUDE.md`, `docs/` (PLAN, ESTADO, DECISIONES, REGLAS-NEGOCIO, TRAMPAS) y `docs/legacy/esquema-v2.sql` (esquema de la v2, solo referencia).
- **A1 · Monorepo, herramientas y CI:** raíz adaptada de Mostrador y cinco workspaces casi vacíos (`apps/desktop`, `apps/monitor`, `packages/core`, `packages/contracts`, `packages/ui`), cada uno con una prueba mínima. `npm run check` en verde en Fedora. `windows.yml` corre `npm ci` y `check`; CI de Windows en verde en el PR #1. `vite` 7.3.8 está fijado en la raíz para que Vitest no use Vite 8. Electron, React, SQLite y el `postinstall` de Electron entran en la A2.
- **A2 · Caja base desde Mostrador:** `apps/desktop` es una caja Electron con lo de Mostrador:
  - **Ventana:** sin menú; devuelve el foco al contenido; Ctrl+R, Ctrl+Shift+R, F5 y el zoom bloqueados; Alt sola y F10 no abren el menú de Windows; si la ventana se cae, se recarga sola.
  - **Arranque y main:** instancia única; permisos de sesión en `false`; `showMessage`; electron-log con tope de 5 MB.
  - **IPC:** contrato `call()` con origen confiable, solo-desarrollo y zod. Sesión y permisos: A3.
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
- **A3 · Usuarios, sesión y permisos.** Desde Mostrador B1, adaptado:
  - **Permisos:** catálogo de 18 claves en `@pos/core` (`permissions.ts`), roles `admin` y `personal`. `usuarios.admin` y `config.admin` son solo de admin: la pantalla no los ofrece y main rechaza la petición (`VALIDACION`).
  - **Migración `0001_usuarios`:** tabla `operators` (UUID, `updated_at`, sin nada de esta caja ni `mobile_access`) y `login_locks` (intentos y bloqueo de **esta** caja, aparte para que la F3 no los pise).
  - **Configuración inicial:** sin usuarios, la caja pide crear el primer admin (se revisa dentro de la transacción).
  - **Sesión** en main sin caché (`AuthService`); contraseña con scrypt, de 8 a 64; bloqueo de 5 min tras 5 intentos, guardado en SQLite; cambio de contraseña obligatorio exigido por main (`access.ts`).
  - **Usuarios:** alta, edición, contraseña temporal, desactivar y activar (nunca se borra), desbloquear. El negocio no se queda sin admin activo; nadie se desactiva ni se cambia el rol a sí mismo.
  - **IPC:** cada canal pide sesión por omisión; los públicos lo declaran. Diagnóstico exige `config.admin`.
  - **Bitácora:** `Audit` inyectado que escribe en el log (sin secretos).
  - **Pantallas** en HTML simple con botones grandes: Configuración, Entrar, Cambiar contraseña, Inicio y Usuarios.
  - **Pruebas:** unitarias de catálogo, contrato, contraseña, acceso, IPC, auth, usuarios y configuración; e2e `usuarios.spec.ts` (configuración inicial, login, Diagnóstico sin permiso, alta de personal, bloqueo y desbloqueo, último admin). `cierre-brusco.spec.ts`: matar el árbol de procesos de Electron y reabrir; el admin sigue, el personal sigue bloqueado y SQLite recupera lo que quedó en `caja.db-wal`. `ventana-caida` ahora entra como admin y revisa que la sesión siga tras la caída.
- **D1a · Sucursal, caja y bitácora:**
  - **Identidad de la caja** (`station.ts`): `device_id` se crea una vez al arrancar; `branch_id` apunta a `branches`. Las dos viven en `settings`. `requireStation(tx)` da los dos ids a cada registro de operación.
  - **Sucursal antes que nada** (`Sucursal.tsx`, canal `setup.createBranch`): la pide toda caja sin sucursal, tenga o no usuarios, así que una base de la A3 se conserva. La misma pantalla se ampliará en la F3 y la G4.
  - **Candado en main** (`access.ts`): sin sucursal solo responden `app.info`, `setup.status` y `setup.createBranch`; lo demás, `CONFLICTO`.
  - **Migración `0002_sucursal`:** tablas `branches` y `audit_log`.
  - **Bitácora en la base:** `writeAudit(tx)` para la misma transacción del cambio (la sucursal ya lo usa) y `createAudit` para lo de la A3. Si `createAudit` no puede escribir, deja el registro en el log y no lanza.
  - **`normalizeText`** de Mostrador en `@pos/core`.
  - **Pruebas:** `handlers.test.ts` abre una base de la A3 con los canales reales (el login sin sucursal se rechaza y no escribe nada). Las e2e cubren la sucursal, la configuración a medias y que la sucursal siga tras un cierre brusco.
- **C1 · Prueba de impresión** (rama `feat/c1-impresion`, **sin cerrar**: falta medir en la PC de la caja):
  - **Diagnóstico › Prueba de impresora**, también en el `.exe`, solo con `config.admin`. Manda el mismo ticket por dos métodos: A (HTML con el driver) y C (RAW ESC/POS con `resources/raw-print.ps1`). Canales `diag.printers` y `diag.printTest`.
  - **Código** en `src/main/devices/`. Solo mide: no es `Printer`, que es de la C2.
  - **Log:** una línea por intento, con método, impresora, tiempo y resultado.
  - **Pruebas:** bytes, argumentos, código de salida y e2e con una impresora simulada (`POS_FAKE_PRINTER`, solo en desarrollo y con `POS_DATA_DIR`). El script real solo corre en el CI de Windows.

## Siguiente

- **Visita a la caja** con `docs/C1-VISITA.md` y el `.exe` del CI de la rama. Con lo medido se llena el ADR-014 en la misma rama y se mezcla.
- La D1b (catálogo) en sesión nueva, rama `feat/d1b-catalogo`; su diseño está en `docs/PLAN.md`. B y C en paralelo cuando haya datos (ver `docs/PLAN.md`).
- En la visita de la C1 se cierra también lo que falta de la A4.

## Pendientes del negocio

Ver los **PENDIENTE** de `docs/REGLAS-NEGOCIO.md`. Los que bloquean pronto:
- Apertura de caja con efectivo inicial (E3).
- Qué imprime cocina al editar una comanda (E2).
- Fecha de la segunda sucursal (decide si entra antes o después del lanzamiento; el modelo va preparado en los dos casos).

## Pendientes técnicos

- **E:** lo que mueve dinero escribe su bitácora con `writeAudit(tx)`. Usuarios y sesión (A3) todavía la escriben después del cambio: un apagón justo en medio pierde ese registro.
- **F:** cambiar la contraseña pide internet (ADR-013). Hoy se cambia solo en la caja.
- **A4, en la visita de la C1, en la PC de la caja con el `.exe` del CI:**
  - Confirmar que «Forzar caída» no aparece en Diagnóstico (desde la A3 hay que entrar como admin para abrirlo).
  - Convivencia con la v2 (ADR-009): las carpetas de la v2 no cambian y la v2 sigue funcionando.
  - Terminar la app desde el Administrador de tareas y reabrirla de inmediato: confirmar que abre y que no se perdió nada (usuarios, sesión y bloqueos).

## Problemas conocidos

- **Producción (v2) sigue con sus problemas** hasta el lanzamiento (ADR-001): log que crece en la PC de la caja, API de Render sin autenticación, contraseña de la base en el historial del repo viejo y Supabase sin RLS. No se toca; se resuelve al apagar Render y pausar el Supabase viejo (G3).
