# Plan de desarrollo

**Sin fechas:** se avanza en orden, sobre la marcha. Las tareas se pueden afinar al llegar a ellas; si cambia el alcance, se cambia aquí primero.
**Lanzamiento:** al terminar la etapa G. H e I llegan después, con el sistema ya en producción.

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
| A3 | Usuarios, sesión y permisos | Núcleo | Usuario y contraseña (scrypt) desde Mostrador B1, sin PIN. Roles iniciales: admin, cajero y quien toma órdenes (ver REGLAS, pendiente). Catálogo de permisos propio de Koko's en `@pos/core`. Bloqueo tras 5 intentos. El usuario nunca se borra; la tienda no se queda sin admin |
| A4 | Prueba en Windows | Ivan | Instalar el `.exe` del CI en la PC de la caja o una igual. Probar: foco tras un diálogo, escribir enseguida, Ctrl+R, Alt sola, instancia única |

## B · Rediseño (fase 3)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| B1 | Dirección visual | Ivan | En Figma: pantalla de venta, comandas, cobro, corte y monitor. Paleta, tipografía y tamaños táctiles |
| B2 | Tokens y componentes | **Aislado** | `@pos/ui` con los tokens de Koko's (no los de Mostrador) y los componentes base sobre React Aria: botón, campo, diálogo, tabla, tarjeta de producto, avisos sin robar el foco |

## C · Impresora (fase 4, riesgo #1)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| C1 | Prueba de impresión | **Aislado** | Desde main, sin módulos nativos nuevos: imprimir en la impresora real de la pizzería un ticket de prueba con corte y apertura de cajón. Evaluar las opciones del ADR-006 y dejar la elegida en un ADR con lo medido |
| C2 | `Printer` real | Núcleo | Implementación elegida detrás de la interfaz `Printer` (de Mostrador): cola, reintento, estado visible («Impresora desconectada») sin reiniciar la app, configuración de la impresora de cliente y de cocina. Un fallo nunca deshace la venta |

## D · core (fase 5)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| D1 | Catálogo | Núcleo | Categorías, productos, grupos de modificadores y modificadores, zonas de envío. Todo enlazado por id (no por nombre). El grupo de especialidades se marca con una bandera, no por su texto. Centavos. Pantalla de catálogo para el admin |
| D2 | Pedido y recibo | Núcleo | Reglas puras en `@pos/core`: precio de un renglón con especialidades gratis y extras, envío por viaje o por artículo, total. El pedido guarda renglones con producto, modificadores (id, nombre y precio congelados) y envío como renglón. `buildReceipt(pedido)` arma el ticket del cliente y la orden de cocina desde la base; reimprimir usa la misma función con «REIMPRESIÓN» |

## E · Caja local (fase 6)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| E1 | Venta y cobro | Núcleo | Mostrador y domicilio. Cobro con efectivo, tarjeta o transferencia; con efectivo, «pagó con» y cambio. UUID desde que se abre el cobro (idempotente). Folio corto por día. Imprime según REGLAS |
| E2 | Comandas abiertas | Núcleo | Abrir, agregar, editar y cancelar una comanda; cobrarla después. Qué imprime cocina al editar: según REGLAS (pendiente) |
| E3 | Caja y corte | Núcleo | Apertura, entradas y salidas (los gastos de hoy) con motivo, corte con efectivo contado, diferencia y foto inmutable. Desglose por método de pago |
| E4 | Ventas del día | Núcleo | Historial, detalle, reimprimir, cancelar con motivo y permiso, corregir método de pago con bitácora |
| E5 | Respaldos | **Aislado** | Desde Mostrador F2: automático diario y al cerrar el corte, carpeta externa, 30 copias |

## F · Nube y monitor (fase 7)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| F1 | Supabase | Núcleo | Proyecto de desarrollo local (CLI + podman). Tablas espejo con RLS desde el día uno, `has_permission()` igual al catálogo de `@pos/core` (prueba que los compara), pgTAP |
| F2 | Sincronización | Núcleo | Desde Mostrador E2: outbox en orden, lotes, reintentos, atorados, latido, una sola caja conectada |
| F3 | Usuarios en el monitor | Núcleo | Desde Mostrador E3: usuarios espejo, código de tienda y QR |
| F4 | Comandas desde el monitor | Núcleo | `store_commands` desde Mostrador E4, con el pedido estructurado de D2. Hasta 5 personas a la vez. La caja revalida precios y permisos, aplica e imprime cocina |
| F5 | Pantallas del monitor | Núcleo | Tomar orden (catálogo con modificadores), estado de mis comandas, reportes del día y corte para el dueño |

## G · Lanzamiento (fase 8)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| G1 | Importador de catálogo | **Aislado** | Script de solo lectura contra el Supabase de la v2: categorías, productos, modificadores y zonas a la base nueva, con vista previa. No se migran tickets ni gastos (ADR-007) |
| G2 | Instalador y versiones | Núcleo | Desde Mostrador F2: fuses, electron-updater con repo público de versiones, entornos de GitHub y variables del Supabase de producción. Las versiones se publican solo desde `main`, con tag `vX.Y.Z` |
| G3 | Piloto y corte | Ivan | Supabase de producción nuevo. Piloto en paralelo con la v2 (ADR-009). Al confirmar: apagar Render, pausar el Supabase de la v2 (con eso muere la contraseña que quedó en el historial) y quitar a Devin y Copilot del repo viejo |

## H · Inventario de materia prima (fase 9)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| H1 | Insumos y unidades | Núcleo | Insumo con unidad base (g, ml o pieza) y presentaciones con su equivalencia. Movimientos que solo se agregan; la existencia se calcula de ellos |
| H2 | Recetas por versión | Núcleo | Receta por producto y por modificador, con fecha de inicio (temporadas). La venta guarda qué versión usó |
| H3 | Entradas y conteos | Núcleo | Entradas en la presentación que llega, desde la caja y desde el monitor (como comando), con costo. Conteo físico con ajuste y merma |
| H4 | Consumo y reporte semanal | Núcleo | Consumo teórico por venta. Reporte de lunes a domingo por insumo: inicial + entradas − consumo = esperado, contra lo contado |

## I · Estadísticas (fase 10)

| # | Tarea | Carril | Contrato |
|---|---|---|---|
| I1 | Estadísticas | Núcleo | Ventas por hora, por producto, por persona que tomó la orden y por método de pago, en la caja y en el monitor. Se afinan con el dueño antes de empezar |
