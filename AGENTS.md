# AGENTS.md · Contrato para cualquier IA que trabaje en Koko's POS

Léelo completo antes de proponer cambios. Si algo de una conversación anterior contradice este archivo, el código o `docs/`, gana el repo.

## Qué es

Koko's POS: punto de venta de la pizzería Koko's Pizza. Reemplaza a la v2 (repo `KokosPOS`, Express en Render), que sigue en producción sin cambios hasta el lanzamiento.

- **Negocio con sucursales (ADR-012):** hoy una, y la segunda sin fecha. Cada sucursal tiene **una sola caja**, con su impresora y su corte.
- **Caja:** app de escritorio para Windows (Electron) que vende sin internet. Imprime el ticket del cliente y la orden de cocina, y abre el cajón.
- **Monitor:** PWA (celulares, iPad) para quienes toman órdenes (hasta 5 personas a la vez) y para los dueños: comandas a la sucursal elegida, estado de los pedidos y reportes por sucursal y del negocio completo.
- **Nube:** Supabase. Es la dueña de los datos maestros (catálogo, precios, usuarios y permisos), que cada caja copia para vender sin internet; recibe de cada caja su operación (ventas, comandas, cortes); y lleva las comandas del monitor a la caja de la sucursal (ADR-013).

## Fuente de verdad, en este orden

1. El código y las pruebas en `main`.
2. `docs/DECISIONES.md` (ADRs) y `docs/REGLAS-NEGOCIO.md`.
3. `docs/ESTADO.md`: qué está hecho, qué sigue y los problemas conocidos.
4. `docs/PLAN.md` y `docs/TRAMPAS.md`.
5. `docs/legacy/`: el esquema de la v2. Sirve de referencia, no es el diseño nuevo.
6. Conversaciones anteriores con cualquier IA: **no son fuente de verdad**.

Si encuentras una contradicción, dila y pregunta. No la resuelvas por tu cuenta.

## Repo hermano: Mostrador

La infraestructura se toma de Mostrador (`ivaaanDev/mostrador`, clonado junto a este repo): el blindaje de Electron, `showMessage`, el log, el contrato IPC, SQLite con migraciones y respaldos, outbox y sincronización, comandos del monitor, el updater y el CI.

- Se copia el código y se adapta. **Nunca** se copian la interfaz, los textos ni las reglas de negocio de Mostrador (atajos, granel, mayoreo, escáner).
- Al copiar un archivo, copia también sus pruebas.
- El scope de los paquetes (`@pos/*`) se conserva para poder pasar arreglos entre los dos repos (ADR-003).

## Stack (versiones fijadas; no las cambies sin un ADR)

| Capa | Tecnología |
|---|---|
| Runtime y paquetes | Node 24 LTS y npm 11 o más nuevo. Monorepo con npm workspaces: `apps/desktop`, `apps/monitor`, `packages/core`, `packages/contracts`, `packages/ui`, `supabase/` y `e2e/` |
| Caja | Las mismas versiones que Mostrador: Electron 44, electron-vite 5, React 19 y TypeScript 6.0 |
| Base local | better-sqlite3 13 (Node-API, **nunca se recompila**), Drizzle y zod 4 |
| Interfaz | React Aria Components con tokens propios (`@pos/ui`), los de Koko's, no los de Mostrador |
| Monitor | Vite 7, React, PWA y supabase-js |
| Pruebas | Vitest 4.1 (no 5) y Playwright 1.6x |
| Entorno | Se desarrolla en Fedora. El instalador de Windows lo arma GitHub Actions en `windows-latest`. Nunca se usa Wine |

## Reglas de arquitectura

- La ventana de la caja no usa Node, Electron ni la base: todo pasa por `call()` con el contrato de `@pos/contracts`.
- main decide precios, totales y permisos. La ventana solo manda intenciones e identificadores. La ventana nunca manda importes de una venta (precios, totales, cambio): los calcula main. Dos excepciones que main valida: el precio que se captura en el catálogo y lo que captura el cajero al cobrar (cuánto abona con cada método y con cuánto pagó). Con el cobro viaja la intención `paysInFull`: si los pagos ya no cubren el total de main, responde `CONFLICTO` (E1b).
- Dinero en centavos, siempre entero. Fecha de negocio en `America/Mexico_City`; las horas se guardan en ISO UTC.
- Un pedido guarda renglones estructurados: producto, cada modificador con su precio congelado y el envío como renglón propio. Nada de precios dentro de texto.
- El ticket del cliente, la orden de cocina y sus reimpresiones salen de **una sola función** que lee la base (ADR-005).
- Todo registro de operación (venta, comanda, movimiento de caja, corte) lleva `branch_id` (sucursal) y `device_id` (caja). El folio se cuenta por caja y por día.
- **Operación:** la caja donde ocurre es su dueña. Cada cambio que debe llegar a la nube se escribe en `outbox` en la misma transacción. Todo lleva UUID, así que reenviar no duplica.
- **Datos maestros** (catálogo, precios, zonas, usuarios y permisos): la nube es su dueña y cada caja guarda una copia. Se editan solo con internet; sin conexión, la caja vende con su copia, pero no los modifica (ADR-013).
- Usuarios y contraseñas (scrypt) son del negocio, no de una caja: el mismo usuario entra en cualquier sucursal. Los permisos vienen de un solo catálogo en `@pos/core`.
- Lo que el monitor cambia en una caja (comanda, cancelar comanda, entradas y salidas, cerrar corte) es un comando en `store_commands` dirigido a una sucursal. La caja de esa sucursal lo valida otra vez y lo aplica.
- Ningún dispositivo habla con la IP de otro equipo; todo pasa por Supabase. No hay servidor propio: Render desaparece.
- La impresión vive en main, detrás de la interfaz `Printer`. Un fallo al imprimir nunca deshace una venta.

## Prohibido siempre

- `alert`, `confirm`, `prompt` o `dialog.showMessageBox` directos: se usa `showMessage()`.
- Avisos que roben el foco (`win.focus()`, `show()`, modales mientras se escribe).
- Recargar la ventana con F5 o Ctrl+R.
- Procesos hijo con su salida en un pipe, y logs sin tope de tamaño (TRAMPAS: log de 50 GB).
- La llave secreta de Supabase en el repo, la caja o el monitor. Solo existe en el entorno de las Edge Functions.
- Leer, pegar o pedir archivos `.env` reales.
- Conectarse al Supabase de la v2 desde el código o las pruebas. Solo lo toca el importador de catálogo de la G1, y en modo lectura.
- Editar migraciones ya aplicadas. Los cambios de esquema van en una migración nueva.
- Dependencias nativas nuevas, cambiar versiones o cambiar la arquitectura sin un ADR aprobado.
- Desactivar, saltar o debilitar una prueba para que pase.
- Decir que una prueba pasó sin haberla corrido.

## Cómo trabajar una tarea

**Antes de programar, entrega (en modo plan):**
- qué entendiste;
- los archivos que vas a tocar (y de qué archivo de Mostrador sale cada uno, si aplica);
- el plan;
- los riesgos;
- los criterios de aceptación.

Espera el OK.

**Al programar:**
- Toca solo los archivos de la tarea. No renombres ni «mejores» nada fuera de ella.
- No inventes archivos, funciones, canales IPC ni tablas. Si necesitas ver un archivo, pídelo.

**Al terminar, entrega:**
1. los archivos cambiados, con su ruta;
2. las pruebas nuevas o ajustadas;
3. qué debe correr Ivan: `npm run check`, `npm run test:e2e` y las pruebas a mano;
4. qué hay que actualizar en `docs/` (ADR, REGLAS-NEGOCIO, TRAMPAS, ESTADO);
5. el commit sugerido, en formato Conventional Commits.

## Textos y diseño

- Interfaz y documentos en español de México: frases cortas, sin tecnicismos para el cajero.
- Identificadores de código en inglés, salvo los términos de dominio (comanda, corte, especialidad, zona).
- Colores y tipografía solo desde los tokens de `@pos/ui`. No se inventan colores.
