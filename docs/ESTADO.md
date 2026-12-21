# Estado del proyecto

> Este archivo se pega al inicio de cada sesión junto con `AGENTS.md`. Actualízalo en cada rama de tarea, antes de mezclarla a `develop`.

**Último commit en develop:** feat(desktop): ventas del día, reimprimir y cancelar un pedido cerrado (E4a) (#21).
**Versión en main:** ninguna todavía (la v2 sigue en producción).
**Tarea en curso:** E4b hecha y probada a mano, con PR de `feat/e4b-metodo` a `develop`; falta mezclarla. Con ella, la etapa E queda completa.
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
- **A4 · Prueba en Windows:** pasaron a mano la instalación sin administrador, los datos en `%APPDATA%\KokosPOS`, el foco tras el diálogo nativo, Alt sola y F10 sin menú, Ctrl+R, F5 y el zoom bloqueados, y la instancia única. En la visita de la C1, en la PC de la caja: «Forzar caída» no aparece en Diagnóstico; al terminar la app desde el Administrador de tareas reabre y siguen usuarios y sucursal; la v2 sigue imprimiendo. En la visita de la C2: las carpetas de la v2 no cambiaron (ADR-009). La app escribe en `AppData\Roaming\KokosPOS`, `AppData\Local\Programs` y `AppData\Local\@posdesktop-updater`.
- **PC de la caja:** Windows 11 Home 26H2, pantalla de 1920×1080 al 100 %, no táctil, Windows Defender. Impresora POS80 por USB con el «POS80 Driver».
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
- **C1 · Prueba de impresión** (rama `feat/c1-impresion`). **Resultado (ADR-014): se usa el método C, RAW por `raw-print.ps1`.**
  - **Método C:** imprime todo, con dos cortes y el cajón una vez, en 0.55–1.2 s. Acentos con CP850 (`ESC t 2`), 48 columnas.
  - **Método A:** no imprime (hoja en blanco con una tira a la derecha) y el log dice «ok».
  - **Apagada o sin papel:** la app dice «se envió»; ver TRAMPAS. La C2 vigila la cola.
  - El registro de la visita está en `docs/C1-VISITA.md`.
  - El código que solo medía (método A y ticket de prueba) se borró en la C2.

- **B1 · Diseño:** aprobado en Figma (versión «B1 · R4 corregida», la más reciente con ese nombre; liga en `docs/DISENO.md`).
  - **Tokens:** oscuro (caja) y claro (monitor) con contraste medido, Inter, espaciado de 8, radio de 8 px, controles de 48 px y mosaicos de 56 px.
  - **Caja (1366 y 1920):** venta, producto, cobro, comandas y encargos, corte, abrir caja, formulario de producto y Menú.
  - **Monitor (390, 360 e iPad):** sucursal, tomar orden, revisar y enviar, mis comandas, cancelar, agregar a una mesa, en espera y sin conexión.
  - **Prototipo** de dos flujos.
  - **Sin código:** los tokens llegan a `@pos/ui` en la B2.

- **D1b · Catálogo:**
  - **Migración `0003_catalogo`:** `categories` (con emoji), `products`, `modifier_groups` (bandera `is_specialty`), `modifiers` y `delivery_zones` (por sucursal, por viaje o por artículo, sin «requiere nota»). UUID, `name_key`, `active` y `updated_at` en todas.
  - **En la base:** CHECK de entero ≥ 0 en centavos y en especialidades gratis, y de `charge_mode`. Nombre único por alcance, contando los desactivados. Índice único parcial: un solo grupo de especialidades por categoría.
  - **`@pos/core`:** `money.ts` de Mostrador. `parsePesos` cambia: la coma es de miles y «45,50» se rechaza. `catalog.ts` lleva los 24 emoji de Figma (`FOOD_EMOJI`), `DELIVERY_MODES`, `isSellable` y el aviso del precio 0.
  - **`CatalogService`** (de Mostrador, sin búsqueda, códigos, costo ni outbox). Revisa nombres por alcance (si el repetido está desactivado, dice que lo actives), padres desactivados, la reactivación con el padre activo, que grupo y modificador no se muevan, que una especialidad valga 0 y que sin grupo de especialidades se guarde 0 gratis y 0 de extra. Las zonas son solo de esta sucursal. La bitácora va con `writeAudit(tx)` en la misma transacción, con lo anterior (precio, costo o nombre).
  - **Canales:** `catalog.get` (con sesión) y `catalog.saveCategory`, `saveProduct`, `saveGroup`, `saveModifier`, `saveZone` y `setActive` (con `catalogo.editar`).
  - **Pantalla Menú** en HTML simple, desde Inicio con `catalogo.editar`: Productos, Categorías, Especialidades y extras, y Zonas, con buscar y «Ver desactivados». Desactivar va dentro de la ficha, con confirmación en línea.
  - **Pruebas:** unitarias de dinero, emoji, contrato, servicio (copiadas y adaptadas de Mostrador más las de Koko's), canales con permisos y migración sobre una base de la D1a. E2e `catalogo.spec.ts`.

- **D2 · Pedido y recibo** (rama `feat/d2-pedido`). Sin pantalla, canales IPC ni impresión real:
  - **`@pos/core`:** `order.ts` (tipos del pedido, `priceItem`, `deliveryCharge`, `orderTotal`, `checkPayment`, `orderBalance`, `paymentStatus`, `orderStatus`, `isBelowMinDeposit`) y `dates.ts` (`businessDate`, `formatDate`, `formatTime`).
  - **Migración `0004_pedido`:** `orders`, `order_items` (el envío es un renglón, uno como máximo), `order_item_modifiers` y `payments` (pagos y reembolsos, con lo recibido en efectivo). Las cuatro con `branch_id` y `device_id`. Total, saldo y estados no se guardan. Los ids de catálogo y de usuarios van sin llave foránea.
  - **`OrderService`** (`services.orders`): `create` (valida contra el catálogo, congela, asigna el folio, guarda de 0 a n pagos y la bitácora, todo en una transacción; repetir el mismo UUID no duplica), `get` y `receipt`.
  - **`buildReceipt(pedido, { paper, reprint })`** (`services/receipt.ts`): papeles `ticket`, `cuenta` y `cocina`. Devuelve `TicketLine[]`; la C2 hace `encodeRows(layout(...))` y agrega cajón y cortes.
  - **`escpos.ts`:** «·» agregado a la tabla CP850.
  - **Pruebas:** unitarias de las reglas, del servicio sobre una base real, de cada papel renglón por renglón y de la migración sobre una base de la D1b. Sin e2e nuevas.

- **B2 · Tokens y componentes** (rama `feat/b2-ui`; ADR-016). Solo `packages/ui`; ninguna pantalla cambia:
  - **Para la E1:** `import '@pos/ui/styles.css'` una vez y `data-theme="dark"` en `<html>` (el monitor, `light`). Los componentes salen de `@pos/ui`; los importes, la hora y la fecha les llegan ya con formato.
  - **Tokens:** `src/tokens/tokens.ts` es la fuente y `tokens.css` se genera con `npm run tokens -w @pos/ui`.
  - **Componentes:** `Button`, `IconButton`, `TextField`, `Checkbox`, `ProductTile`, `ModifierTile`, `PaymentMethod`, `ChipGroup` y `Chip`, `Quantity`, `Card`, `Dialog`, `NoticeRegion` con `useNotices`, `StatusLabel`, `OrderLine`, `OrderRow`, `CatalogRow`, `NavTab` y `StatusBar`.
  - **Avisos:** región propia con `role=status`, porque el Toast de React Aria se anuncia como diálogo. Éxito dura 5 s, u 8 s si trae una acción («Deshacer»); aviso y error se quedan. `NoticeRegion` se monta vacía desde el principio.
  - **Inter 4.1** en el paquete, sin internet.
  - **Galería:** `npm run gallery -w @pos/ui`, con `?tema=oscuro` o `?tema=claro`. No sale en la caja.
  - **Pruebas:** contraste WCAG de cada par en los dos temas, colores sueltos, `tokens.css` al día y comportamiento de los componentes.

- **C2 · Impresora** (rama `feat/c2-impresora`; ADR-015):
  - **Medido en la caja** (`docs/C2-VISITA.md`): 0.9 s por pedido y 8.1 s el primero tras prender la impresora; por eso se vigila 12 s. Apagada o sin cable: avisa y se puede cancelar, sin tocar lo de la v2. **Sin papel o con la tapa abierta no se detecta** (TRAMPAS).
  - **Para la E1:** `printing.print(newOrderJob(pedido, { printTicket }))`, sin esperarlo. Nunca lanza.
  - **`newOrderJob`** (`services/order-job.ts`): cocina siempre, salvo encargo; ticket según la casilla; cajón si entró efectivo. `jobBytes` (`devices/print-job.ts`) arma el envío único.
  - **`PrintingService`** (`services/printing.ts`): un trabajo a la vez, sin reintento, avisos, cancelar y estado. Evento `printer.changed`.
  - **`raw-print.ps1`:** `send`, `status` y `cancel`, con código de salida y archivo de resultado.
  - **Canales:** `printer.status`, `printer.cancelPending` y `printer.dismissNotice` con sesión; `printer.list`, `printer.select`, `diag.printSample` y `diag.printerFlags` con `config.admin`.
  - **Pantallas:** estado y avisos en Inicio (`EstadoImpresora`); elegir impresora, pedido de ejemplo y «Leer estado» en Diagnóstico. La elección vive en `settings` (`printer_name`).
  - **`toPrintable`** (`escpos.ts`): emoji, comillas y rayas salen legibles.
  - **Para probar en Fedora:** `POS_FAKE_PRINTER=Simulada POS_DATA_DIR=/tmp/kokos npm run dev`; con `atorada` en `/tmp/kokos/impresora-simulada.txt`, el trabajo se queda, como con la impresora apagada. El texto de cada trabajo que recibe, también si se atora, queda en `/tmp/kokos/impresiones/NNN-<pedido>.txt`, con `[CORTE]` y `[CAJÓN]`.
  - **Pruebas:** unitarias de cada parte y e2e `impresion.spec.ts`. La cola real de Windows (atorar, cancelar sin tocar lo ajeno, salir) solo corre en el CI.

- **E5 · Respaldos**. Desde Mostrador F2, adaptado:
  - **`BackupService`** (`services/backup.ts`): `.backup()` a un `.tmp`, `integrity_check`, renombrado y copia externa. Un solo archivo, 30 por carpeta, sin tocar otros. Si OneDrive o el antivirus tienen el archivo, reintenta 3 veces.
  - **Cuándo:** uno por día de negocio (al abrir y cada 30 minutos revisa si falta), al cerrar el corte (E3b) y a mano. Uno a mano cuenta como el del día: si ya hay uno de hoy, al reabrir no sale el automático, aunque haya ventas después. Sin sucursal no hay automático.
  - **Dónde:** `<datos>\respaldos` y, afuera, la carpeta elegida o `Documentos\KokosPOS\Respaldos`. Si la elegida no está, usa la de por omisión con aviso y no la recrea.
  - **Permiso `config.admin`:** canales `backup.status`, `backup.now`, `backup.pickFolder` y `backup.useDefaultFolder`, pantalla Respaldos y evento `backup.changed` (no se manda a otra sesión: trae rutas).
  - **Bitácora:** `respaldo.manual` y `respaldo.carpeta`, sin rutas. El log tampoco las lleva en lo de respaldos.
  - **Linux:** `datos/`, `respaldos/` y la carpeta de por omisión en 0700; la base y los respaldos en 0600 (`private-files.ts`).
  - **Tema oscuro:** la caja ya carga `@pos/ui/styles.css` con `data-theme="dark"`.
  - **Medido en Fedora:** `integrity_check` detiene main ~0.1 s con 5,000 pedidos (24 MB) y ~0.5 s con 20,000 (96 MB).
  - **Restaurar, a mano** (probado en Fedora, 19 dic 2026; falta en Windows)**:** cerrar la app; en `%APPDATA%\KokosPOS\datos`, apartar `caja.db`, `caja.db-wal` y `caja.db-shm`; copiar ahí el respaldo con el nombre `caja.db`; abrir. La hora en el nombre del archivo es UTC: 6 horas más que la de la pizzería. Lo hecho después de ese respaldo se pierde, también en la bitácora.
  - **Pruebas:** unitarias de la regla, el servicio, los canales, los permisos de Linux y las variables de prueba; e2e `respaldos.spec.ts`.

- **E1a · Venta y guardar**. Sin migración:
  - **Marco** (`Marco.tsx`): barra lateral (Venta, Menú y Ajustes, según permisos), menú de usuario, barra de estado y avisos. Reemplaza a Inicio y a `EstadoImpresora`. Usuarios, Diagnóstico y Respaldos se abren desde Ajustes, cada uno con su permiso.
  - **Venta** (`venta/`): `draft.ts` (el pedido en curso, funciones puras), `useSale`, `Venta`, `ProductoDialog` y `DatosDialog`.
  - **Canales:** `orders.save` (`comanda.crear`), `sale.get` y `sale.keep` (con sesión). Topes en `ORDER_LIMITS` (`@pos/core`), los mismos en el contrato y en la pantalla.
  - **`SaleService`** (`services/sale.ts`): guarda e imprime, y tiene el pedido en curso en memoria. Un reintento no vuelve a imprimir.
  - **`OrderService.create`** devuelve `{ order, isNew, missingDepositCents }`. El mismo UUID con otro contenido da `CONFLICTO`. Un encargo bajo el mínimo escribe `anticipo.menosDelMinimo`.
  - **`@pos/ui`:** `SearchField`, `OrderInfo`, `OptionGroup`, `Sidebar`, `UserMenu`, los íconos de las pantallas y el logo (SVG de Figma).
  - **Pantallas viejas:** siguen en HTML simple, con los botones y la pestaña elegida en los colores de `@pos/ui`. Su texto queda en 16 px, el tamaño de cuerpo aprobado en DISENO.
  - **Licencia de Inter** en `resources/licencias/Inter.txt`; el CI revisa que esté.
  - **Pruebas:** unitarias de cada parte y e2e `venta.spec.ts`. `ventana-caida.spec.ts` revisa también que el pedido a medias vuelva.

- **E1b · Cobro y papeles** (rama `feat/e1b-cobro`):
  - **Canales:** `orders.charge` (`venta.cobrar`), `orders.sendKitchen` (`comanda.crear`), `orders.reprintKitchen` (`venta.reimprimir`), `sale.minDeposit` (con sesión) y `sale.setMinDeposit` (`config.admin`).
  - **Cobrar:** la ventana manda cada pago, con cuánto pagó y `paysInFull`; `OrderService.create` responde `CONFLICTO` con el total nuevo si no cubren el de main. Saldo y cambio los calcula main.
  - **Diálogo** (`venta/CobroDialog.tsx`, con `cobro.ts` de funciones puras): «Pagó con» empieza exacto y seleccionado, y Enter cobra. Después, el cambio queda en el panel hasta el siguiente producto.
  - **Migración `0005_papeles`:** `order_prints`, una fila por papel mandado (`services/prints.ts`, reglas en el ADR-015). Los pedidos anteriores no se rellenan.
  - **Cajón:** `DRAWER_MAX_WAIT_MS` pasa de 10 a 14 s.
  - **Anticipo mínimo:** ajuste `min_deposit_cents` (`services/deposit.ts`), en Ajustes → «Anticipo mínimo».
  - **`@pos/ui`:** `InlineMessage`, `AddedPayment`, etiqueta visible en `PaymentMethod`, `isDisabled` en `ChipGroup` y `selectOnFocus` en `TextField`.
  - **Pruebas:** unitarias de cada parte y e2e `cobro.spec.ts`, que también mata la app con un trabajo atorado.

- **E2a · Comandas, cobro del saldo y cancelar** (rama `feat/e2-comandas`):
  - **Canales:** `orders.list` y `orders.get` (con sesión), `orders.collect` (`venta.cobrar`), `orders.setDelivered` y `orders.printBill` (`comanda.crear`), y `orders.cancel`: su permiso depende de lo pagado, así que lo revisa `OrderService.cancel`. Evento `orders.changed`, sin datos.
  - **Migración `0006_reembolsos`:** `payments.refund_of`, el pago que devuelve cada reembolso.
  - **Repetir no duplica:** el UUID de cada reembolso nace al abrir el diálogo. La misma petición responde lo guardado, sin papel ni cajón; con otros ids sobre uno ya cancelado, `CONFLICTO`. Entregar y deshacer, igual. El tope de lo devuelto se lee dentro de la transacción.
  - **Ventana** (`comandas/`): `lista.ts` y `textos.ts` (funciones puras), `useComandas`, `Comandas`, `Detalle` y `CancelarDialog`. `CobroDialog` también cobra el saldo.
  - **`@pos/ui`:** `MenuButton`, que comparte su menú con `UserMenu`.
  - **Medido en Fedora:** `orders.list` detiene main ~40 ms con 20,000 pedidos.
  - **Pruebas:** unitarias de cada parte (`saved-orders.test.ts`, con dos cancelaciones desde dos conexiones) y e2e `comandas.spec.ts`.

- **E2b · Editar un pedido guardado** (rama `feat/e2b-editar`):
  - **Canales:** `orders.update` (`comanda.crear`; si cobra, también `venta.cobrar`; si devuelve, el permiso de cancelar) y `sale.keepEdit` (con sesión).
  - **`OrderService.update`:** renglones, datos y cobro o reembolso en una transacción. Lleva la versión del pedido (`updated_at`): si cambió mientras se editaba, `CONFLICTO`. Repetir la misma petición responde lo guardado, sin otro papel ni cajón.
  - **Precios:** lo guardado conserva los suyos. La ventana arma el catálogo de entonces (`venta/guardado.ts`) y usa las mismas cuentas de siempre.
  - **`@pos/core`:** `kitchenDiff` (`kitchen.ts`) dice qué cambió, para el papel y para la pantalla; `splitRefund` reparte el reembolso.
  - **Migración `0007_cambios_cocina`:** `orders.kitchen_revision`, y `revision` e `is_change` en `order_prints`. Cocina gana el estado `outdated` (ADR-015).
  - **Papel:** `cambio` en `buildReceipt`; `editedJob` decide qué sale.
  - **Ventana** (`venta/`): `Captura` es lo común a vender y editar; `Edicion`, `editar.ts` (funciones puras) y `useEdit`. La edición a medias vive en main, aparte del pedido en curso. `ReembolsoDialog` sirve para cancelar y para editar.
  - **Pruebas:** unitarias de cada parte (`edit-order.test.ts`) y e2e `editar.spec.ts`; `ventana-caida.spec.ts` revisa que la edición vuelva.

- **E3a · Caja abierta** (rama `feat/e3-corte`; ADR-017).
  - **Canales:** `cash.status` y `cash.cut` (con sesión; sin `caja.verEsperado`, `cash.cut` no trae importes), `cash.open` (`caja.abrir`), `cash.moveIn` (`caja.entrada`) y `cash.moveOut` (`caja.salida`). Evento `cash.changed`, sin datos.
  - **Migración `0008_caja`:** `cash_sessions`, `cash_movements` y `payments.cash_session_id`, con seis triggers escritos a mano (TRAMPAS). Ya trae las columnas del cierre.
  - **`@pos/core`:** `cash.ts` (`buildCashCut`, `redactCashCut`, `withdrawalCheck`).
  - **`CashService`** (`services/cash.ts`) y `services/cash-session.ts`, con la caja abierta y sus cuentas; `OrderService` usa este último en cada pago y reembolso.
  - **Ventana** (`corte/`): `Corte`, `AbrirCaja`, `MovimientoDialog`, `cuentas.ts` (funciones puras) y `useCaja`. Su `whenOpen` ofrece abrir la caja antes de cobrar o devolver.
  - **Pruebas:** unitarias de cada parte (`cash.test.ts`, con la migración sobre una base de la E2b) y e2e `caja-abierta.spec.ts`. Las que cobran abren la caja en su preparación (`seedCash`, `abrirCaja`).

- **E3b · Cierre del corte** (rama `feat/e3b-corte`; ADR-017):
  - **Canales:** `cash.count` y `cash.close` (`caja.corte`); `cash.history`, `cash.historyDetail` y `cash.reprint` (`caja.verEsperado`).
  - **Migración `0009_conteo`:** `cash_sessions.count_started_at`, para que el cajón abra una sola vez al contar aunque la app se reinicie.
  - **`@pos/core`:** `cashDifference`, `compareCash`, la foto (`CashSnapshot`) y `redactSnapshot`, que la recorta en el corte ciego.
  - **`CashService`:** `count`, `close`, `history`, `historyDetail` y `reprint`. `onClosed` llama a `backup.afterCorte()`.
  - **Papel:** `buildCutReceipt` (`services/cut-receipt.ts`), función pura sobre la foto ya recortada.
  - **Ventana** (`corte/`): `ContarPanel`, `CortesAnteriores` y `Tarjetas`, las cuentas que comparten la caja abierta y un corte anterior.
  - **Pruebas:** unitarias de cada parte (`cut-receipt.test.ts`, el papel renglón por renglón) y e2e `corte.spec.ts`, con corte ciego y un cierre brusco después de cortar.

- **E4a · Ventas del día** (rama `feat/e4-ventas`). Sin migración:
  - **Canales:** `history.day`, `history.search` y `history.order` (`venta.verDelDia`), y `orders.reprintTicket` (`venta.reimprimir`). Se llaman `history.*` porque `sale.*` es el pedido en curso. Cancelar es el `orders.cancel` de la E2a, sin cambios.
  - **`HistoryService`** (`services/history.ts`): solo lee. El SELECT de la lista (`services/order-summaries.ts`) es el mismo de Comandas.
  - **`@pos/core`:** `dayRange`, `paymentTotals` (la misma cuenta del corte) y `matchesOrder`.
  - **Papel:** `printedAt` en los papeles de cocina, para «PEDIDO DEL», que no sale en un encargo (ADR-015); `reprintTicketJob`.
  - **Ventana** (`historial/`): `Ventas`, `VentaDetalle`, `useHistorial` y `resumen.ts` (funciones puras).
  - **Medido en Fedora con 20,000 pedidos:** un día, 1–3 ms; buscar detiene main ~0.1 s, por eso espera a que se deje de escribir.
  - **Pruebas:** unitarias de cada parte (`history.test.ts`, `resumen.test.ts`) y e2e `ventas.spec.ts`.

- **E4b · Corregir el método de un pago** (rama `feat/e4b-metodo`; ADR-017). Cierra la etapa E:
  - **Canal:** `orders.correctMethod` (`venta.metodoPago`). Avisa con `orders.changed`, que Corte y Ventas ya escuchan.
  - **Migración `0010_correcciones`:** `payment_corrections` y tres triggers escritos a mano (TRAMPAS). No reconstruye `payments`: los de la `0008` siguen.
  - **`OrderService.correctMethod`:** repetir la misma petición no escribe nada; si el pago ya tiene otro método, `CONFLICTO`.
  - **`HistoryService`:** las correcciones de cada pago, cómo quedó en la foto (`cutMethod`) y cuántos del día no coinciden con su papel (`correctedAfterCut`).
  - **`@pos/core`:** `isCorrectable`, para main y para la pantalla.
  - **Ventana** (`historial/`): `CorregirPagoDialog`, desde el pago en el detalle.
  - **Pruebas:** `payment-corrections.test.ts`, con la migración sobre una base de la E3b, y e2e en `ventas.spec.ts`, con un cierre brusco después de corregir.

## Siguiente

- F1, Supabase (ver su fila en PLAN), desde `develop` con la E4b mezclada. Antes de la F, revisar si el repo sigue público (abajo, en Pendientes).

## Pendientes

**Negocio** (no bloquean):
- Precios distintos por sucursal.
- Orden de categorías y productos en Venta: hoy alfabético; si la familia quiere un orden propio, se agrega después.
- Pantalla de cocina o solo la orden impresa.
- Mesas con número fijo.
- Fecha de la segunda sucursal (decide si entra antes o después del lanzamiento; el modelo va preparado en los dos casos).

**Próxima visita a la caja:**
- **Emoji:** revisar los 24 con Segoe UI Emoji.
- **Respaldos (E5):** revisar si Documentos está en OneDrive (existe `C:\Users\Ivan\OneDrive`). Elegir una USB, escribir de inmediato al cerrar el diálogo, respaldar, desconectarla y respaldar otra vez. Restaurar un respaldo con los pasos de la E5. Medir `integrity_check`: el log dice «revisado en N ms».
- **Impresora (C2):** cerrar y abrir la app con un trabajo atorado, escribir mientras sale el aviso y dejar la app abierta 5 minutos.
- **Cajón (E1b):** con la POS80, que un cobro detrás de un trabajo lento abra el cajón dentro de los 14 s.
- **Cancelar (E2a):** con efectivo por devolver, que salga «CANCELADO» y abra el cajón; y con la impresora apagada al cancelar, que al prenderla salga la orden y detrás «CANCELADO».
- **Editar (E2b):** que el papel «CAMBIO A UNA ORDEN» se lea bien en la cocina; y con la impresora apagada al guardar, que «Cancelar impresión» deje «A cocina le falta el último cambio».
- **Caja (E3a):** que el cajón abra al abrir la caja con fondo, y con una entrada y una salida.
- **Corte (E3b):** que el cajón abra al empezar a contar, que el papel se lea bien y que haya espacio para firmar.
- **Ventas (E4a):** reimprimir el ticket de una venta en efectivo sin que abra el cajón, y que «PEDIDO DEL» se lea bien en un papel de cocina de otro día (en un encargo no sale).

**Técnicos:**
- **Impresora, experimento opcional:** preguntarle su estado real (papel y tapa) con `DLE EOT` y `ReadPrinter`, desde el mismo script y sin dependencias nuevas.
- **Fuera de la E4** (Ivan, dic 2026): corregir el método de un reembolso y enseñar las correcciones en «Cortes anteriores».
- **Figma:** cambiar ahí `text-subtle` oscuro a `#A0948A`, como en el código. En la caja, quitar «Cerrar sesión» del menú de usuario.
- **Pantallas viejas** (Sucursal, Configuración, Entrar, Menú, Usuarios y Diagnóstico): rediseñarlas con `@pos/ui`.
- **Después:** los demás componentes de Figma (comanda del monitor, conexión y opción de emoji) llegan con su pantalla.
- **E:** lo que mueve dinero escribe la bitácora con `writeAudit(tx)`; la A3 todavía la escribe después del cambio y un apagón justo en medio pierde ese registro.
- **F:** cambiar la contraseña pide internet (ADR-013). Hoy se cambia solo en la caja.
- **F3:** adoptar o descartar lo creado en la caja; renombrar sucursales; fotos de productos.
- **Antes de la F o la G1:** revisar si el repo sigue público (hoy no tiene datos reales ni secretos).
- **Mostrador:** aplicarle el mismo ajuste de CI al retomarlo (comparten la cuota de 2 GB).

**Validación:** la familia probó el prototipo y lo aprobó (antes de la E1).

## Problemas conocidos

- **Producción (v2) sigue con sus problemas** hasta el lanzamiento (ADR-001): log que crece en la PC de la caja, API de Render sin autenticación, contraseña de la base en el historial del repo viejo y Supabase sin RLS. No se toca; se resuelve al apagar Render y pausar el Supabase viejo (G3).
