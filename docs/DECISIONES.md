# Decisiones

Cada decisión tiene contexto, lo que se decidió y lo que implica. Si una cambia, se marca como reemplazada y se agrega una nueva; no se borra.

---

## ADR-001 · Repo nuevo y Supabase nuevo; la v2 no se toca

**Contexto.** La v2 (`KokosPOS`) tiene problemas de raíz: el log crece sin límite (50 GB), las reimpresiones no cuadran con la venta, depende de Render para vender y su API no tiene autenticación. Arreglarlo en el mismo repo implicaría tocar producción a cada paso.

**Decisión.** Repo nuevo `kokos-pos` y un Supabase de producción nuevo. La v2 sigue sin cambios hasta el lanzamiento (G3). No se hacen hotfixes en la v2 salvo emergencia.

**Consecuencias.**
- Los riesgos conocidos de la v2 se aceptan hasta el corte: API abierta, contraseña de la base en el historial de git y Supabase con `GRANT ALL` a `anon` sin RLS. Al lanzar se apaga Render y se pausa el Supabase viejo.
- El log de 50 GB se atiende a mano en la PC de la caja mientras tanto.

---

## ADR-002 · Arquitectura: caja local, nube como réplica, monitor por la nube

> **Ajustado por el ADR-013:** la caja sigue siendo la dueña de su operación, pero los datos maestros (catálogo, precios, zonas, usuarios y permisos) pasan a ser de la nube.

**Contexto.** En la v2 todo el negocio pasa por Render: sin internet, o con Render dormido, no se vende. El backend local solo imprime.

**Decisión.** La misma forma que Mostrador:
- La caja vende con SQLite local, imprime y abre el cajón.
- Supabase replica por outbox.
- El monitor manda comandas como `store_commands`, que la caja revalida y aplica.
- No hay servidor propio ni conexiones en LAN.

**Consecuencias.**
- Render y UptimeRobot desaparecen.
- La caja es la fuente de verdad. Si se cae internet, la caja sigue vendiendo; las comandas del monitor esperan a que vuelva.

---

## ADR-003 · Stack de Mostrador y scope `@pos/*`

**Decisión.**
- Las mismas versiones fijadas que Mostrador (su ADR-001 y su ADR-008): Electron 44, electron-vite 5, React 19, TypeScript 6.0, better-sqlite3 13 sin recompilar, Drizzle, zod 4, React Aria, Vite 7, Vitest 4.1, Playwright y Node 24 con npm 11.
- Los paquetes conservan el scope `@pos/*`.

**Consecuencias.**
- Un arreglo de infraestructura se pasa entre repos casi sin cambios.
- Subir una versión aquí no obliga a subirla en Mostrador, pero se anota en ambos.

---

## ADR-004 · Blindaje de Electron contra los problemas de la v2

| Problema en la v2 | Causa | Regla |
|---|---|---|
| Campos en gris que no aceptan escritura hasta presionar Alt | Diálogos nativos (`alert`/`confirm`) que quitan el foco del sistema | Sin menú; `showMessage()` devuelve el foco; ESLint prohíbe `alert`, `confirm` y `prompt` |
| Ctrl+R pierde la selección de periféricos | El estado vivía en la ventana | Recarga y zoom bloqueados; sesión, pedido y periféricos viven en main y SQLite |
| Periféricos que «se desconectan» hasta reiniciar | Conexión abierta una vez, sin reconexión | Impresora con estado y reintento (C2) |
| Log de 50 GB | Append sin tope, salida duplicada y, probablemente, un bucle EPIPE en un hijo huérfano | electron-log con tope de 5 MB; sin procesos hijo con pipe |
| `nodeIntegration` encendido y sin aislamiento de contexto | Configuración de la plantilla | Ventana sin Node; todo por `call()` |

---

## ADR-005 · Pedido estructurado y un solo recibo

**Contexto.** En la v2 el recibo se arma dos veces y de forma distinta: al vender, desde el carrito; al reimprimir, desde la base. Además, los extras viven en el texto (`"Peperoni (+$15)"`) y la impresora los separa con una regex; el envío va repartido dentro del precio de cada artículo; y el total lo manda la pantalla.

**Decisión.**
- Dinero en centavos.
- El pedido guarda renglones con producto y modificadores (id, nombre y precio congelados), y el envío como renglón propio.
- main recalcula el total.
- `buildReceipt` arma el ticket del cliente y la orden de cocina **solo desde la base**. La venta original y cualquier reimpresión usan la misma función.

**Consecuencias.** Reimprimir siempre da el mismo ticket. Editar una comanda no duplica el envío ni pierde modificadores. El inventario (etapa H) puede calcular el consumo por modificador.

---

## ADR-006 · Impresión sin módulos nativos (reemplazado por el ADR-014)

**Contexto.** En la v2, `@thiagoelg/node-printer` obligó a compilar con node-gyp y VS Build Tools y a copiar binarios a mano. Mostrador prohíbe recompilar módulos nativos.

**Opciones a medir en la C1** con la impresora real:
- **Red:** ESC/POS por TCP al puerto 9100 con `node:net`. No necesita módulo nativo; requiere impresora de red.
- **USB por el spooler de Windows:** enviar el ESC/POS en crudo (RAW) a la cola de impresión, sin addon nativo.
- **HTML con el driver:** `webContents.print` silencioso. Ojo: una ventana oculta de impresión es una causa conocida de robo de foco (ADR-004).

**Decisión.** Reemplazado por el ADR-014: se eligió el método RAW por la cola de Windows.

---

## ADR-007 · Solo se migra el catálogo

**Decisión.** El importador (G1) lee del Supabase de la v2, en modo de solo lectura, las categorías, productos, modificadores y zonas. Tickets y gastos no se migran; quedan de consulta en el Supabase viejo hasta que se pause.

**Consecuencias.** Las estadísticas empiezan desde el lanzamiento. Si después se quiere el historial, se exporta a CSV antes de pausar el proyecto viejo.

---

## ADR-008 · Inventario y estadísticas después del lanzamiento

**Contexto.** Son las necesidades nuevas más grandes, pero no arreglan los problemas de producción y dependen de que el negocio entregue sus recetas.

**Decisión.** Etapas H e I, después de G. Desde la D2, el pedido guarda los modificadores como datos para que el consumo sea calculable sin migraciones de datos.

**Alternativa descartada.** Meterlas antes del lanzamiento. A favor, un solo arranque. En contra, retrasa arreglar reimpresiones, log y dependencia de internet.

---

## ADR-009 · App y datos separados de la v2

**Decisión.**
- `appId` nuevo (no `com.kokospos.app`).
- Carpeta de datos propia: ni `~/kokopos` ni la carpeta de datos de Electron de la v2.
- Puerto: ninguno. La caja nueva no abre `:3000`.

**Consecuencias.** Las dos versiones se pueden instalar en la misma PC para el piloto en paralelo (G3), sin pelear por archivos ni por puertos.

---

## ADR-010 · Git flow

**Decisión.**
- `main` es lo instalado en la pizzería y cada versión lleva tag.
- `develop` integra.
- Cada tarea va en `feat/<id>-<nombre>` o `fix/<nombre>`, sale de `develop` y vuelve a `develop`.
- `develop` pasa a `main` cuando Ivan decide sacar versión.
- Un arreglo urgente de una versión instalada va en `hotfix/<nombre>` desde `main` y se mezcla a `main` y a `develop`.

**Consecuencias.**
- El CI corre en `develop`, en `main` y en los PR a cualquiera de las dos.
- Las versiones (electron-updater) solo se publican desde `main` (G2).
- `develop` es la rama por omisión en GitHub, para que los PR apunten ahí.

---

## ADR-011 · Avisos de npm audit en herramientas de empaquetado

**Contexto.** `npm audit` marca 1 aviso alto en `tar`, que llega por `electron-builder`. Solo se usa al armar el instalador en el CI; no viaja dentro del `.exe` ni del monitor.

**Decisión.** Se acepta, como el ADR-019 de Mostrador. Se revisa en la G2 al subir `electron-builder`.

**Consecuencias.**
- Un aviso en una dependencia que sí llega a la caja o al monitor se atiende de inmediato, con su propio ADR si cambia versiones.

---

## ADR-012 · Un negocio, varias sucursales, una caja por sucursal

**Contexto.** Habrá una segunda sucursal, sin fecha confirmada. Cada sucursal tendrá su propia impresora y su propio corte. En temporada alta tampoco se usa una segunda caja: siempre es una por sucursal.

**Decisión.**
- **Jerarquía:** negocio → sucursales → una caja activa por sucursal. Es la regla de Mostrador «una sola caja conectada por tienda» (su ADR-017), aplicada a cada sucursal.
- **Registros de operación:** todos llevan `branch_id` y `device_id` desde su primera migración (D1 en adelante).
- **Folio:** corto, por caja y por día.
- **Impresoras y corte:** son de la caja; cada caja configura las suyas.
- **Datos compartidos:** catálogo y precios son del negocio y hoy son los mismos en todas las sucursales. Las zonas de envío son de cada sucursal, porque dependen de su ubicación.
- **Usuarios:** son del negocio; la misma persona entra en cualquier sucursal.
- **Monitor:** elige la sucursal a la que manda la comanda. Los reportes se ven por sucursal y del negocio completo.

**Consecuencias.**
- Se lanza con la sucursal actual. Abrir la segunda es dar de alta la sucursal e instalar su caja (G4), no un cambio de código, siempre que la F se haya probado con dos cajas.
- Precios distintos por sucursal quedan fuera por ahora. Si llegan, se agregan como excepción por sucursal, sin cambiar el modelo.
- El inventario (H) es por sucursal.

---

## ADR-013 · Datos maestros en la nube, operación en la caja

> **Excepción temporal (D1):** mientras no exista la nube (hasta la F3), la sucursal y el catálogo se crean y se editan en la caja.

**Contexto.** Con una sola caja, la caja puede ser dueña de todo y solo subir (como en Mostrador). Con dos, si cada una editara su catálogo o sus usuarios sin conexión, se desfasarían y habría conflictos que resolver.

**Decisión.**
- **Datos maestros** (catálogo, precios, modificadores, zonas, usuarios, permisos y configuración del negocio):
  - La nube es su dueña.
  - Cada caja guarda una copia y vende con ella sin internet.
  - Se editan **solo con internet**, desde una caja o desde el monitor de alguien con permiso. La edición se valida en la nube y baja a todas las cajas.
- **Operación** (ventas, comandas, movimientos de caja, cortes y bitácora): la dueña es la caja donde ocurrió. Sube por `outbox`, como en Mostrador.
- **Antes de la nube (A3 a E):** la caja trabaja con datos maestros locales. Las tablas ya llevan UUID y `updated_at`, para que en la F3 pasen a ser una copia de la nube sin migrar datos.

**Consecuencias.**
- Nunca hay dos copias editables de un mismo dato, así que no se necesita resolver conflictos.
- Sin internet no se puede cambiar un precio ni dar de alta un usuario. Es aceptable en este negocio y se avisa en pantalla.
- **Contraseñas:**
  - Cambiar una pide internet, como en Mostrador E3.
  - La caja guarda el hash (scrypt) para permitir entrar sin conexión.
  - En la nube, el hash solo lo leen las cuentas de las cajas, nunca el monitor.
- La etapa F crece con una tarea nueva: F3, datos maestros desde la nube.
- La primera caja crea el negocio y el primer admin. Las siguientes se conectan con una cuenta del negocio y bajan todo de la nube; no pasan por la configuración inicial.

---

## ADR-014 · Impresión RAW por la cola de Windows (método C)

> Reemplaza al ADR-006. Medido en la C1, el 14 de diciembre de 2026; el registro completo está en `docs/C1-VISITA.md`.

**Contexto.**
- **La caja:** Windows 11 Home 26H2 y Windows Defender.
- **La impresora:** una térmica genérica de 80 mm por USB, número de serie ML2-S2-MX-00427, «POS80» en Windows, con el driver del fabricante («POS80 Driver»). Su papel en el driver es de 80 × 3276 mm y corta «After one page».
- **Lo que se imprime:** el ticket del cliente y la orden de cocina salen en un trabajo con dos cortes, y el cajón abre solo con el ticket.
- **Sin módulos nativos nuevos** (ADR-003). La opción de red del ADR-006 no aplica: la impresora es USB.

**Métodos medidos** con el mismo ticket desde Diagnóstico:
- **A · Driver:** HTML con `webContents.print` silencioso en una ventana oculta.
- **C · RAW:** bytes ESC/POS a la cola de Windows (winspool) con `resources/raw-print.ps1`, sin pipes.

| | A · Driver | C · RAW |
|---|---|---|
| ¿Imprimió? | **No.** Hoja en blanco con una tira a la derecha (el inicio de las palabras) | Sí: ticket y orden de cocina |
| ¿Lo que dice el log? | `resultado=ok` | `resultado=ok` |
| Acentos | — | Bien con `ESC t 2` (CP850) y `ESC t 19` (CP858); mal con `ESC t 16` (CP1252) |
| 48 columnas | — | Sí: la regla cabe en un renglón |
| Cortes | — | Dos |
| Papel de sobra | — | Normal, sin desperdicio |
| Cajón | — | Una vez, antes del primer corte, con `ESC p 0 27 112` |
| Tiempo del envío (log) | 0.89–2.7 s | 0.55–1.2 s. El primero es el más lento (1.15 s), porque arranca PowerShell |
| ¿Robó el foco? | No se vio ventana | No; no se perdió ninguna letra |
| Impresora apagada o sin papel | No se probó | Dice «se envió». Ver TRAMPAS |

- **Por qué falló A**, sin depurar: probablemente el tamaño de página a la medida (80 mm × alto del ticket) no coincide con el papel del driver (80 × 3276 mm).
- **B · koffi a winspool.drv:** no se programó; no hizo falta.

**Decisión.**
- **Método C.** main arma los bytes ESC/POS y `raw-print.ps1` los manda a la cola como un trabajo `RAW`. PowerShell sale con `stdio: 'ignore'` y el resultado se lee del código de salida.
- **Página de códigos:** CP850 con `ESC t 2`, precedido de `ESC @` y `FS .`.
- **Ancho:** 48 columnas en letra normal y 24 en doble ancho.
- **Cajón:** `ESC p 0 27 112`. **Corte:** avance de papel y `GS V 0`.
- **Sin dependencias nativas.** El método A no se usa.

**Consecuencias.**
- La C2 implementa `Printer` con el método C; la impresión no depende de cómo esté configurado el driver.
- Que Windows acepte el trabajo no asegura que salga el papel: el código de salida 0 solo dice que entró a la cola. La C2 tiene que vigilar el trabajo en la cola (PLAN, fila C2).
- Lo de la caja solo funciona en Windows. En Fedora, el método C se prueba con unitarias y en el CI de Windows con una impresora pausada.
- Depende de que la PC deje correr PowerShell y `Add-Type`. En esta caja, Defender lo permitió.

---

## ADR-015 · Cola de impresión y vigilancia

> Aceptado. Medido en la caja en la segunda visita; el registro está en `docs/C2-VISITA.md`.

**Contexto.** Con el método C (ADR-014), Windows acepta el trabajo aunque la impresora esté apagada o sin papel: el ticket sale después, solo, y abre el cajón. `getPrintersAsync` de Electron 44 ya no da el estado de la impresora.

**Decisión.**
- **Un envío por pedido:** ticket, cajón, corte, cocina y corte. Sin ticket, el cajón va primero. Sin papeles, solo el pulso.
- **`print` nunca lanza.** La venta se guarda antes y no espera a la impresora; el aviso llega por el evento `printer.changed`.
- **Vigilancia:** el mismo `raw-print.ps1` que manda el trabajo mira la cola hasta 12 s. Si sigue ahí o marca error: «La impresora no respondió». Después se revisa cada 5 s, y el aviso se quita solo si sale.
- **Nombre propio:** cada trabajo se llama `Koko's POS <uuid>`. Se busca y se cancela por ese nombre, nunca por número, porque Windows los reutiliza. Los trabajos de la v2 no se tocan.
- **Sin reintento automático** (cambia lo que decía el ADR-004, «estado y reintento»): repetir duplica papeles y abre el cajón otra vez.
- **Lo que sigue espera en la caja,** en memoria, y no en la cola de Windows. Un trabajo que esperó más de 14 s sale sin abrir el cajón (E1b; antes, 10 s).
- **«Cancelar impresión»** borra lo atorado, descarta lo que espera y dice qué no salió. Lo puede usar cualquiera con sesión; queda en la bitácora.
- **Registro de papeles (E1b):** cada papel de un pedido se anota en `order_prints` justo antes de mandarlo, y después su resultado.
  - *No salió:* falló sin llegar a la cola, o se canceló.
  - *Salió:* dejó la cola de Windows.
  - *No se sabe:* cuenta como que salió. Cocina se repite con «Reimprimir cocina», que dice «REIMPRESIÓN»: es mejor una hoja de más que cocinar doble.
  - *Al arrancar:* si sigue en la cola, está en espera y el aviso dice qué pedido es. Si ya no está, no se sabe. Al cambiar de impresora, tampoco.
  - Un trabajo que solo abre el cajón no se anota. Si no se puede anotar, se imprime igual y queda en el log.
- **Cancelar un pedido (E2a):** si su orden ya salió, está en espera o no se sabe, sale «CANCELADO» en cocina, en un trabajo nuevo.
  - Con la orden atorada o en espera no se saca de la cola: al volver la impresora sale la orden y, detrás, «CANCELADO». Cocina recibe los dos papeles juntos. Descartarla arriesga perder el aviso si ya había salido.
  - En una mesa sale aunque ya se haya servido: la caja no lo sabe.
- **Editar un pedido (E2b):** cocina recibe un papel «CAMBIO A UNA ORDEN», con lo agregado, lo quitado y los datos nuevos.
  - Cada edición que cocina debe conocer sube `orders.kitchen_revision`. Cada papel guarda qué revisión lleva y si es solo un cambio (`revision`, `is_change`).
  - Cocina está al día si salió una orden completa y todos los cambios posteriores. Si falta alguno, porque falló, se canceló o se perdió al cerrar la app, la caja dice «A cocina le falta el último cambio».
  - Qué sale al guardar: si la orden ya salió o está en espera, solo el cambio; si le falta uno anterior, completa con «REIMPRESIÓN»; si nunca salió, completa, salvo un encargo, que se manda a mano.
- **Fecha en cocina (E4a):** todo papel de cocina que se imprime otro día lleva «PEDIDO DEL» y la fecha del pedido, en grande junto al folio: la orden, su reimpresión, «CANCELADO» y «CAMBIO A UNA ORDEN». El folio se cuenta por día y puede repetirse con uno de hoy.
  - `buildReceipt` recibe cuándo se imprime (`printedAt`), obligatorio en los papeles de cocina, y sigue siendo pura.
  - Un encargo no lleva «PEDIDO DEL»: la única fecha en grande es la de «ENCARGO PARA», para que cocina no confunda las dos fechas. Cuándo se pidió va siempre en un renglón chico, «Pedido el …», sea o no de otro día.
- **Evento `orders.changed` (E2a):** sale cuando cambia un pedido o lo que se sabe de sus papeles. `printer.changed` no basta: no sale si un papel se imprime normal.
- **Estado:** banderas de `GetPrinter`, leídas al abrir, con cada impresión y cada 60 s. La pantalla dice «Impresora conectada», no «lista»: no se sabe si tiene papel.

**Lo que se midió** con la POS80 y su driver:

| | Resultado |
|---|---|
| Pedido normal | 0.9 s en total; 0.26 s en la cola |
| Primer pedido tras prender la impresora | 8.1 s en total; 6.8 s en la cola |
| Apagada o sin el cable USB | Windows marca `WORK_OFFLINE` (0x400) en los atributos; las dos se ven igual. Avisó en 8.6–8.9 s (con 8 s de vigilancia) |
| Al arreglarla sin cancelar | El ticket sale una vez y abre el cajón; el aviso se quita solo en 1–4 s |
| Al cancelar y después arreglarla | No sale nada ni abre el cajón. El trabajo de la v2 siguió en la cola y salió |
| Sin papel o con la tapa abierta | **Windows no se entera:** estado 0x0 y trabajo dado por impreso |

**Por qué 12 s.** Con 8 s, el primer pedido del día quedaba a 1.2 s de dar un aviso falso. 12 s deja 5 s de margen; a cambio, el aviso de una impresora apagada tarda unos 13 s. Los 5 y 60 s se quedan.

**Consecuencias.**
- «Salió de la cola» no asegura que el papel salió.
- **Sin papel o con la tapa abierta no se detecta ni se puede cancelar.** La impresora guarda el trabajo en su memoria y, al arreglarla, sale completo, abre el cajón y agrega un ticket con símbolos. Detectarlo pide preguntarle a la impresora (`DLE EOT` con `ReadPrinter`): experimento opcional, en ESTADO.
- **El trabajo atorado lleva el cajón:** ya está en Windows, así que lo abre al arreglar la impresora, salvo que se cancele. Los que esperaban en la caja más de 14 s salen sin abrirlo.
- El cajón espera más (14 s) que la vigilancia (12 s): un cobro detrás de un trabajo lento que sí salió abre el cajón. Quien cobró sigue enfrente.
- El cajón depende de la impresora: apagada no abre, y sin papel abre hasta que se le pone. La llave la tiene el dueño.
- Si la app se cierra, lo que esperaba se pierde (queda en el log); el pedido sigue en la base. Nunca se mandó, así que su cocina cuenta como «nunca salió» y se manda con «Mandar a cocina».
- **Corte de luz justo entre anotar y mandar:** la cocina queda en «no se sabe» y sale con «REIMPRESIÓN», aunque nunca haya llegado a la impresora. Se acepta: es raro y es mejor que cocinar doble.
- Los pedidos anteriores a la migración `0005_papeles` no tienen registro: su cocina cuenta como «nunca salió».

---

## ADR-016 · Dependencias de `@pos/ui`

**Contexto.** La B2 crea los componentes. React Aria Components ya estaba en el stack (ADR-003); faltaban los íconos que pide `DISENO.md` y cómo probar componentes.

**Decisión.** Versiones exactas. **Ninguna es nativa** ni corre código al instalarse.

| Paquete | Versión | Para qué | ¿Llega a la caja? |
|---|---|---|---|
| `react-aria-components` | 1.23.0 | Componentes accesibles. Primera vez que se instala | Sí |
| `lucide-react` | 1.94.0 | Íconos de interfaz (licencia ISC). Solo se empaqueta el que se usa | Sí |
| `jsdom` | 31.3.0 | Página simulada para las pruebas de componentes en Vitest | No |
| `@testing-library/react` | 16.3.3 | Montar componentes y buscarlos por su papel y su texto | No |

**Inter no es dependencia:** va el archivo oficial 4.1 con su licencia OFL en `packages/ui/src/fonts/`.

**Alternativas descartadas.**
- Copiar los SVG de Figma: unos 46 archivos a mantener a mano.
- Probar solo con Playwright: más lento, y hoy las e2e abren la caja, no la galería.

**Consecuencias.** El ADR-011 aplica a las dos primeras: un aviso de seguridad en ellas se atiende de inmediato.

---

## ADR-017 · Caja abierta y foto del corte

> Aceptado. La caja abierta llegó en la E3a; contar, cerrar y la foto, en la E3b; corregir un pago, en la E4b.

**Contexto.** La v2 corta por día, sin fondo inicial ni efectivo contado. Aquí un anticipo entra un día y el pedido se entrega otro, un reembolso puede devolver un pago ya cortado, y la caja puede quedar abierta de un día para otro.

**Decisión.**
- **El corte es por caja abierta** (`cash_sessions`), no por día: cada una tiene su fondo inicial y su cierre. Una sola abierta por equipo, garantizado por un índice único parcial.
- **Cada pago y cada reembolso guarda en qué caja entró** (`payments.cash_session_id`). El reembolso va en la caja abierta del momento, aunque su pago sea de otra. Los pagos de antes de la migración `0008_caja` quedan en nulo y no cuentan: no se inventa una caja para ellos.
- **Sin caja abierta no se mueve dinero.** main lo revisa dentro de la transacción y responde `CONFLICTO`; la ventana ofrece abrirla y sigue con lo que se iba a hacer.
- **Entradas y salidas solo se agregan** (`cash_movements`). Llevan un UUID que nace en la ventana: repetir la petición no duplica ni vuelve a abrir el cajón.
- **Los triggers respaldan a main:** un pago o movimiento nuevo solo entra a la caja abierta de ese equipo, un movimiento no se edita ni se borra, y una caja cerrada no cambia.
- **La foto** se guarda completa al cerrar (`cut_summary`), con los nombres y los pedidos por cobrar de ese momento. El papel y «Cortes anteriores» solo leen de ella. Cancelar después un pedido ya cortado no la cambia.
- **Cerrar es una transacción:** foto, cierre y bitácora (`caja.cerrada`). Después, fuera de ella, salen el papel y el respaldo (`backup.afterCorte()`): si fallan, el corte sigue cerrado. Repetir la petición con lo mismo contado responde lo guardado, sin otro papel ni respaldo; con otra cantidad, `CONFLICTO`.
- **Que ya se empezó a contar se guarda en la caja** (`count_started_at`, migración `0009_conteo`), no en memoria: si la app se reinicia, el cajón no se abre otra vez.
- **Corregir el método de un pago (E4b)** cambia el pago y agrega una fila en `payment_corrections` (de qué, a qué, motivo, quién y cuándo), en la misma transacción que la bitácora (`pago.metodoCorregido`).
  - El pago sigue en su caja: si está abierta, sus cuentas cambian solas; si ya se cortó, la foto no se toca.
  - Cómo quedó en la foto se sabe por la primera corrección hecha después del cierre. No se guarda aparte.
  - Triggers de la `0010_correcciones`: una corrección no se edita ni se borra, y de un pago solo pueden cambiar el método y lo recibido.
  - Un pago con algo devuelto no se corrige: su reembolso salió por ese método o en efectivo, y la regla dejaría de cumplirse.
- **Corte ciego:** main recorta lo que manda según `caja.verEsperado`; la ventana no recibe lo que no debe enseñar.
- **Cuándo abre el cajón:**

| Momento | ¿Abre? |
|---|---|
| Abrir la caja con fondo mayor que $0.00 | Sí: entra el fondo |
| Abrir la caja con $0.00 | No |
| Entrada o salida de efectivo | Sí |
| Empezar a contar en el cierre («Cuenta el efectivo», con `caja.corte`) | Sí, una vez por caja abierta, con su bitácora (`corte.contar`). Repetirlo no |
| Papel del cierre | No: ya se abrió al contar |
| Reimprimir | Nunca |

**Por qué al contar y no al cerrar.** Si abriera hasta confirmar el cierre, cada noche haría falta la llave solo para contar. No es «Abrir cajón sin venta»: en los tres casos (abrir, mover y contar) entra o sale efectivo.

**Alternativas descartadas.**
- Corte por día de negocio, como la v2: una caja abierta después de medianoche partiría el efectivo en dos.
- Corregir solo pagos de la caja abierta: el error casi siempre se nota después, al revisar la terminal o el banco.
- Ligar los pagos viejos a una caja inventada: su corte tendría un fondo que nadie contó.
- Pedir la apertura antes de entrar a Venta: estorba para tomar pedidos, que no mueven dinero.

**Consecuencias.**
- Si el cajón no abre (impresora apagada o sin elegir), la caja queda abierta o el movimiento registrado, y un aviso pide usar la llave.
- Si alguien empieza a contar por error a media tarde, en la noche hace falta la llave: el cajón ya se abrió para ese corte.
- Un error en una entrada o salida se corrige con el movimiento contrario; los dos quedan a la vista.
- Probando montos de salida se puede deducir lo esperado sin el permiso (TRAMPAS).
- Después de corregir un pago ya cortado, Ventas de ese día no coincide con el papel firmado. Se avisa en el día y en el pago; «Cortes anteriores» todavía no lo dice.
- Reintentar un cobro cuyo pago ya se corrigió responde `CONFLICTO`: no cobra dos veces. Una edición abierta de ese pedido también, y hay que abrirla otra vez.
