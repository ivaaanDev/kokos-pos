# Plan de desarrollo

**Sin fechas:** se avanza en orden, sobre la marcha. Las tareas se pueden afinar al llegar a ellas; si cambia el alcance, se cambia aquí primero.
**Lanzamiento:** al terminar la G3, con la sucursal actual. La segunda sucursal entra con la G4 cuando abra. H e I llegan después, con el sistema ya en producción.

**Columna «Carril»:**
- **Núcleo:** toca contrato IPC, base, permisos o sincronización. Va en secuencia, una tarea a la vez.
- **Aislado:** se puede hacer en paralelo en otra rama, porque no toca los mismos archivos.
- **Ivan:** trabajo fuera de Claude Code (diseño, pruebas en la pizzería, decisiones con el negocio).

Cada tarea termina cuando `npm run check` y las e2e pasan, el CI está en verde, `docs/ESTADO.md` está actualizado y la rama está mezclada a `develop` (git flow, ADR-010). `develop` pasa a `main` cuando Ivan decide sacar versión.

---

## A · Base (fases 1 y 2 de la pizarra)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| A0 | Documentos iniciales y ramas | Ivan | `AGENTS.md`, `CLAUDE.md`, `docs/` y `docs/legacy/esquema-v2.sql` en `main` como primer commit. Crear `develop` desde `main` y ponerla como rama por omisión en GitHub, para que los PR apunten ahí |
| A1 | Monorepo, herramientas y CI | Núcleo | Raíz como la de Mostrador: workspaces, `.npmrc` (`save-exact`, `engine-strict`), `.node-version` 24, `.gitattributes` (`* text=auto eol=lf`), `.gitignore`, `.editorconfig`, ESLint (con la regla que prohíbe `alert`/`confirm`/`prompt`), `tsconfig.base.json`. Los cinco workspaces existen y compilan aunque estén casi vacíos. `npm run check` en verde. `.github/workflows/windows.yml` corre `check` en `windows-latest` con push a `develop` y `main`, PR a esas dos y manual (las e2e y `dist:win` se agregan en la A2) |
| A2 | Caja base desde Mostrador | Núcleo | Copiar y adaptar: `window.ts` (sin menú, foco, sin recarga ni zoom, ventana caída que se recarga), instancia única, `dialogs.ts` (`showMessage`), `log.ts` (electron-log con tope de 5 MB), contrato IPC (`call()`), `paths.ts`, SQLite con migraciones seguras y respaldos. `appId` y carpeta de datos propios, distintos a los de la v2 (ADR-009). Pantalla mínima «Koko's POS» con Diagnóstico. E2e de humo: abre, Ctrl+R no recarga, segunda instancia no abre, la ventana caída se recupera. CI con e2e y `dist:win` (sube el `.exe`) |
| A3 | Usuarios, sesión y permisos | Núcleo | Desde Mostrador B1, adaptado (REGLAS «Usuarios y permisos»). Usuario y contraseña (scrypt), sin PIN. Roles `admin` y `personal`; catálogo de permisos de Koko's en `@pos/core` (el de REGLAS), con permisos por usuario. Bloqueo tras 5 intentos. Nunca se borra; el negocio no se queda sin admin activo. Configuración inicial: la primera caja crea el primer admin. Usuarios del **negocio** (ADR-013): UUID y `updated_at`, sin nada atado a esta caja, para que en la F3 pasen a ser copia de la nube. Diagnóstico pide `config.admin` |
| A4 | Prueba en Windows | Ivan | Instalar el `.exe` del CI en la PC de la caja o una igual. Probar: foco tras un diálogo, escribir enseguida, Ctrl+R, Alt sola, instancia única |

## B · Rediseño (fase 3)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| B1 | Dirección visual | Ivan | Parte de `docs/DISENO.md` (auditoría de la v2, reglas de interfaz y paleta propuesta). En Figma: pantalla de venta, comandas y encargos, cobro (pago mixto y anticipo), corte y monitor. Paleta, tipografía y tamaños táctiles |
| B2 | Tokens y componentes | **Aislado** | `@pos/ui` con los tokens de Koko's (no los de Mostrador) y los componentes base sobre React Aria: botón, campo, diálogo, tarjeta de producto, avisos sin robar el foco. En lugar de una tabla, los renglones de comanda y de catálogo de Figma |

## C · Impresora (fase 4, riesgo #1)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| C1 | Prueba de impresión | **Aislado** | Desde main, sin módulos nativos nuevos: imprimir en la impresora real de la pizzería un ticket de prueba con corte y apertura de cajón. Evaluar las opciones del ADR-006 y dejar la elegida en un ADR con lo medido |
| C2 | `Printer` real | Núcleo | Solo el método C (ADR-014), detrás de la interfaz `Printer` (de Mostrador). Primero, medir si el driver POS80 reporta el estado (sin papel, apagada). Después de enviar, vigila el trabajo en la cola unos segundos. Si sigue ahí o marca error: aviso «La impresora no respondió» con «Cancelar impresión», para que no salga tarde, duplicado ni abra el cajón. Estado visible sin reiniciar la app y configuración de la impresora. Un fallo nunca deshace la venta |

## D · core (fase 5)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| D1a | Sucursal, caja y bitácora | Núcleo | Rama `feat/d1a-sucursal`. Identidad de la caja (`device_id`, `branch_id`) en `settings` y tabla `branches`. Una caja sin sucursal la pide antes que nada y main no atiende otra cosa; sin pantalla de alta de sucursales. `audit_log` como tabla con `branch_id` y `device_id` |
| D1b | Catálogo | Núcleo | Rama `feat/d1b-catalogo`, con la D1a ya en `develop`. Catálogo del negocio: categorías, productos, grupos de modificadores y modificadores. Zonas de envío por sucursal. Todo enlazado por id; el grupo de especialidades lleva bandera. Centavos, UUID y `updated_at` (ADR-013). Pantalla para quien tenga `catalogo.editar`. Diseño acordado abajo |
| D2 | Pedido y recibo | Núcleo | Reglas puras en `@pos/core`: precio de un renglón con especialidades gratis y extras, envío por viaje o por artículo, total. El pedido guarda renglones con producto, modificadores (id, nombre y precio congelados) y envío como renglón. Tiene de 0 a n pagos (método, monto, hora, caja, sucursal y usuario), y una fecha y hora de entrega si es encargo; saldo, estado de pago y estado del pedido se calculan en `@pos/core` (REGLAS «Pagos» y «Estados del pedido»). `buildReceipt(pedido)` incluye los pagos y lo que resta, y arma el ticket del cliente y la orden de cocina desde la base; reimprimir usa la misma función con «REIMPRESIÓN» |

**Diseño acordado de la D1b** (su sesión entrega su propio plan a partir de esto):

- **Tablas** (migración nueva), con UUID, `name_key` (`normalizeText`), `active`, fechas y centavos con CHECK ≥ 0:
  - `categories`: nombre y emoji.
  - `products`: categoría, precio base, si cobra envío, especialidades gratis y precio de especialidad extra.
  - `modifier_groups`: categoría y bandera de especialidad.
  - `modifiers`: grupo y precio extra.
  - `delivery_zones`: sucursal, costo y si es por viaje o por artículo. Sin «requiere nota»: la nota de domicilio nunca es obligatoria (REGLAS, «Pedido»).
- **Nombres repetidos:** se rechazan dentro del mismo alcance (REGLAS, «Catálogo»), con índice único. Cuentan también los desactivados: el error dice que lo actives.
- **Nada se borra: se desactiva.** No hay botón de borrar junto a Editar. Algo desactivado no acepta hijos nuevos y los que tiene se conservan. Un producto se puede vender si él y su categoría están activos.
- **Un grupo no cambia de categoría.** Un producto sí.
- **Canales:** `catalog.get` (con sesión: todo el catálogo y las zonas de esta sucursal); `catalog.saveCategory`, `saveProduct`, `saveGroup`, `saveModifier`, `saveZone` y `catalog.setActive` (con `catalogo.editar`).
- **Bitácora:** cada cambio se escribe en la misma transacción con `writeAudit(tx)`, como Mostrador, con el precio anterior.
- **Formulario de producto en secciones:** Datos, Precio, Especialidades (gratis y precio de la extra) y Envío. La sección Especialidades aparece solo si la categoría tiene un grupo de especialidades. «Cobra envío» viene apagado por omisión.
- **Un solo grupo de especialidades por categoría** (índice único parcial). Los modificadores de ese grupo no tienen precio propio: se guarda 0 y el formulario no lo pide, porque se cobra el precio extra del producto.
- **Categoría:** nombre y emoji, elegido de una lista corta de emoji de comida.
- **Diseño:** pantallas de la B1 en Figma (Menú: Productos, Categorías, Especialidades y extras, Zonas), enlazadas en `docs/DISENO.md`.
- **Producto con precio 0:** se acepta, con aviso.
- **De Mostrador:** `CatalogService` con sus pruebas, solo lo que aplica (sin códigos, granel, existencia, costo, búsqueda ni outbox), y `parsePesos` y `formatMXN` de `money.ts`.
- **Fuera:** precios del pedido y recibo (D2), importador de la v2 (G1) e imágenes de categoría (B).

## E · Caja local (fase 6)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| E1a | Venta y guardar | Núcleo | Marco de la caja y Venta como pantalla principal: categorías, productos, especialidades y extras, envío, «Vaciar» con «Deshacer». Comer aquí, pasa a recoger y domicilio; con fecha y hora, encargo. «Guardar mesa», «Guardar comanda» y «Guardar encargo». El mismo UUID con otro contenido da `CONFLICTO`. Cada pedido lleva `branch_id` y `device_id`; folio corto por caja y por día. Imprime según REGLAS |
| E1b | Cobro y papeles | Núcleo | Uno o varios pagos (efectivo, tarjeta o transferencia); con efectivo, «pagó con» y cambio. Pagar completo, al entregar o con anticipo (REGLAS «Pagos»). UUID por pago desde que se abre el cobro. La ventana manda lo que captura el cajero y `paysInFull`; si ya no cubre el total, `CONFLICTO`. Mínimo de anticipo como ajuste (`config.admin`). Cajón: espera máxima de 14 s. Migración con la hora en que salió cada papel y los canales «Mandar a cocina» y «Reimprimir cocina»: el envío se anota al mandarlo y se resuelve al arrancar (en la cola, en espera; si ya no está y no se sabe, cuenta como salió) |
| E2a | Comandas, mesas y encargos | Núcleo | Pestaña «Comandas»: una lista con lo abierto y su detalle. Cobrar el saldo, «Entregado» con «Deshacer», «Mandar a cocina» el día de la entrega, «Reimprimir cocina» e «Imprimir cuenta». Cancelar con motivo, permiso y reembolso ligado a su pago; repetir la petición no devuelve dos veces |
| E2b | Editar un pedido guardado | Núcleo | Agregar, quitar y cambiar renglones o datos; lo guardado conserva su precio. Cocina recibe solo «AGREGADO», «QUITADO» o «CAMBIO». Cobrar con cambios sin guardar, en un paso. Bajar el total por debajo de lo pagado genera reembolso. Si el papel del cambio no salió, la caja lo dice (REGLAS) |
| E3a | Caja abierta | Núcleo | Apertura con fondo inicial (puede ser $0.00). Cada pago y cada reembolso queda en la caja abierta; con la caja cerrada se toman pedidos, pero cobrar o devolver ofrece abrirla. Entradas y salidas (gasto, sueldo o retiro) con motivo y cajón. Pestaña «Corte» con lo cobrado por método, el efectivo esperado y «Por cobrar»; sin `caja.verEsperado`, sin importes (REGLAS) |
| E3b | Cierre del corte | Núcleo | «Cuenta el efectivo» abre el cajón una vez (`corte.contar`). Cierre con efectivo contado, diferencia y foto inmutable; corte ciego sin `caja.verEsperado`, también en el papel. Papel con firmas, sin cajón. Respaldo al cerrar (`backup.afterCorte()`). «Cortes anteriores» con «Reimprimir» |
| E4a | Ventas del día | Núcleo | Pestaña «Ventas»: pedidos y dinero de un día, por método y con reembolsos; búsqueda en todos los días; detalle con pagos y papeles. Reimprimir el ticket y cancelar un pedido cerrado, con reembolso en la caja abierta. Todo papel de cocina de otro día lleva su fecha |
| E4b | Corregir el método de un pago | Núcleo | Con motivo, permiso (`venta.metodoPago`) y bitácora. También los de un corte cerrado, cuya foto no cambia: Ventas dice la diferencia. Migración `0010_correcciones` |
| E5 | Respaldos | **Aislado** | Desde Mostrador F2: automático diario y al cerrar el corte, carpeta externa, 30 copias |

## F · Nube y monitor (fase 7)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| F1 | Supabase | Núcleo | Proyecto de desarrollo local (CLI + podman). Modelo negocio → sucursales → cajas (ADR-012). Tablas espejo de operación y tablas de datos maestros, con RLS por negocio y sucursal desde el día uno. `has_permission()` igual al catálogo de `@pos/core` (prueba que los compara). pgTAP |
| F2 | Sincronización de operación | Núcleo | Desde Mostrador E2 y su `fix/una-caja`: outbox en orden, lotes, reintentos, atorados, latido. **Una caja activa por sucursal** (no por negocio). Integración con **dos cajas** de sucursales distintas contra la Supabase local |
| F3 | Datos maestros desde la nube | Núcleo | **Nueva (ADR-013).** La nube pasa a ser dueña de catálogo, zonas, usuarios y permisos: la primera caja los sube una vez; las cajas bajan cambios (al arrancar, periódico y por Realtime) y venden con su copia sin internet. Editar desde la caja exige internet y se valida en la nube. Hash de contraseña legible solo por las cuentas de caja. Una caja nueva se conecta sin pasar por la configuración inicial. **Pendiente de decidir:** si la nube adopta lo creado en la caja (sucursal, catálogo, usuarios) con los mismos UUID o si se descarta por ser de prueba. La pantalla «¿De qué sucursal es esta caja?» (D1a) se amplía para elegir una que baja de la nube. Renombrar sucursales (desde la nube; hasta entonces, en desarrollo se borra `caja.db`). Fotos de productos (`docs/DISENO.md`): se guardan en la caja y viajan con los datos maestros |
| F4 | Usuarios en el monitor | Núcleo | Desde Mostrador E3: usuarios espejo en Supabase Auth, código del negocio y QR. Los mismos usuarios y permisos que en las cajas |
| F5 | Comandas desde el monitor | Núcleo | `store_commands` desde Mostrador E4, con el pedido estructurado de D2 y la **sucursal destino**. Hasta 5 personas a la vez. Solo la caja de esa sucursal lo aplica, revalida precios y permisos, e imprime cocina. Comandos: crear, **agregar a una comanda o mesa ya recibida** (cocina recibe solo lo agregado) y cancelar. «En espera» si la caja lleva más de 2 min sin latido |
| F6 | Pantallas del monitor | Núcleo | Celular e iPad. Elegir sucursal, tomar orden (catálogo con modificadores), estado de mis comandas. Con permiso: ventas del día y corte por sucursal y del negocio. Diseño de la B1 (`docs/DISENO.md`): mis comandas con detalle, cancelar, agregar a una mesa, en espera y sin conexión; la orden en curso se guarda en el teléfono |

## G · Lanzamiento (fase 8)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| G1 | Importador de catálogo | **Aislado** | Script de solo lectura contra el Supabase de la v2: categorías, productos, modificadores y zonas a la base nueva, con vista previa. No se migran tickets ni gastos (ADR-007), ni la columna «requiere notas» de las zonas |
| G2 | Instalador y versiones | Núcleo | Desde Mostrador F2: fuses, electron-updater con repo público de versiones, entornos de GitHub y variables del Supabase de producción. Las versiones se publican solo desde `main`, con tag `vX.Y.Z` |
| G3 | Piloto y corte | Ivan | Supabase de producción nuevo. Piloto en paralelo con la v2 (ADR-009). Al confirmar: apagar Render, pausar el Supabase de la v2 (con eso muere la contraseña que quedó en el historial) y quitar a Devin y Copilot del repo viejo |
| G4 | Segunda sucursal | Ivan | Cuando abra: alta de la sucursal y sus zonas, instalar su caja, conectarla a la nube (baja catálogo y usuarios), configurar sus impresoras. Sin cambios de código si la F2 y la F3 pasaron con dos cajas |

## H · Inventario de materia prima (fase 9)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| H1 | Insumos y unidades | Núcleo | Insumo del negocio con unidad base (g, ml o pieza) y presentaciones con su equivalencia. Existencia **por sucursal**, con movimientos que solo se agregan; la existencia se calcula de ellos |
| H2 | Recetas por versión | Núcleo | Receta por producto y por modificador, con fecha de inicio (temporadas). La venta guarda qué versión usó |
| H3 | Entradas y conteos | Núcleo | Entradas en la presentación que llega, desde la caja y desde el monitor (como comando), con costo. Conteo físico con ajuste y merma |
| H4 | Consumo y reporte semanal | Núcleo | Consumo teórico por venta. Reporte de lunes a domingo por insumo y por sucursal: inicial + entradas − consumo = esperado, contra lo contado |

## I · Estadísticas (fase 10)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| I1 | Estadísticas | Núcleo | Ventas por hora, por producto, por persona que tomó la orden y por método de pago, por sucursal y del negocio completo, en la caja y en el monitor (con `reportes.ver`). Se afinan con los dueños antes de empezar |
