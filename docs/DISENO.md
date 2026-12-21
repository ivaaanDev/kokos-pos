# Diseño · Koko's POS

Base de la etapa B. Sale de la auditoría de la v2 (10 capturas de la caja y del celular, 12 de diciembre de 2026), hecha con las guías *Cimientos de UI* (7 principios) y *Cimientos de UX* (10 heurísticas de Nielsen). La B1 la cerró el 13 de diciembre de 2026 con el diseño aprobado en Figma. Los tokens de abajo son los finales: la B2 los pasa a `@pos/ui`, y este documento dice qué significan y por qué.

## Archivo de Figma

- **Liga:** https://www.figma.com/design/fDtGVybhx4ELfFglRQGBzU/
- **Versión final:** «B1 · R4 corregida». Hay dos con ese nombre en el historial; vale la más reciente.

| Página | Qué tiene |
|---|---|
| 0 Fundamentos | Logo, color en los dos temas, tipografía, espaciado, radio e íconos |
| 1 Componentes | Cada componente con sus estados y una nota de uso |
| 2 Caja | Venta, Producto, Cobro, Comandas y encargos, Corte, Formulario de producto, Papel y Menú |
| 3 Monitor | Celular (390 y 360) e iPad |
| 4 Prototipo | Dos flujos enlazados: venta a cobro, y orden desde el celular |

Los textos bajo cada pantalla son parte del diseño: dicen cuándo sale y qué pasa después. «Papel» es una guía de contenido, no el ticket final (C2). Si el diseño y `REGLAS-NEGOCIO.md` se contradicen, se pregunta.

## Qué se conserva de la v2

- El precio grande en cada producto y el botón del diálogo con el importe: «Agregar ($340.00)».
- Las categorías como chips con «Todas» al inicio.
- El estado vacío del pedido: «Sin productos aún · Toca un producto para empezar».
- En el corte, «Efectivo esperado» como dato protagonista.
- Tema oscuro cálido y naranja de marca.

## Problemas de la v2 que la etapa B resuelve

Severidad del 0 al 4 (4 = impide la tarea). Entre corchetes, la heurística (H) o el principio (P) que rompe.

| # | Problema | Dónde | Sev. |
|---|---|---|---|
| 1 | Seis acciones del mismo peso al pie del pedido (tres métodos y tres acciones, cinco colores). La acción real, cobrar, no existe con ese nombre: «Imprimir» cobra con ticket y «Sin Ticket» cobra sin él [H04, H02, P01] | Venta | 3 |
| 2 | Especialidades y extras como casillas de 20 px en renglones pegados (8 px entre sí), en una lista larga con scroll; las especialidades van al final. Errores de dedo [H05, P03] | Diálogo de producto | 3 |
| 3 | Borrar (rojo) a 8 px de Editar en cada renglón, sin un paso de confirmación visible [H05, H03] | Menú | 3 |
| 4 | El formulario no pide especialidades gratis ni el precio de la extra; «Cobra envío» viene encendido; las etiquetas son placeholders que desaparecen al escribir [H05, H06] | Nuevo producto | 3 |
| 5 | No hay forma de dejar un pedido pagado, por pagar al entregar o con anticipo (regla nueva, ver `REGLAS-NEGOCIO.md`) [H07] | Venta y comandas | 3 |
| 6 | Comandas solo cobra con efectivo o tarjeta (falta transferencia), y tarjeta es morada aquí y azul en Venta [H04, P07] | Comandas | 2 |
| 7 | El color no significa nada fijo: verde es efectivo, imprimir, agregar, el total y también «Extraer dinero» (una salida pintada como éxito). «Gastos» en rojo pesa más que Venta en la barra [P05, P01] | Toda la app | 2 |
| 8 | Contraste insuficiente: texto blanco sobre naranja 3.0:1, sobre verde 2.8:1, sobre azul 3.2:1 (mínimo 4.5:1) [P05] | Botones | 2 |
| 9 | La foto ocupa más de la mitad de la tarjeta y se repite (la misma pizza en 15 productos, «50 % OFF» genérico): no distingue y caben pocos productos [P06, P04] | Venta | 2 |
| 10 | En el celular, el encabezado ocupa ~190 px, la barra «Ver carrito» tapa la última fila y las categorías se cortan sin indicar que hay más [P04] | Celular | 2 |
| 11 | En el corte cada tarjeta tiene su color (verde, azul, rojo, naranja) y la fecha sale en inglés («12 Dec 2026») [P05, H02] | Corte | 2 |
| 12 | Un mismo concepto con dos nombres («Comandas (Mesas Abiertas)», «Mesa Abierta»); etiquetas en mayúsculas espaciadas; subtítulo «CAJA · POS» que no aporta [H04, P02] | Varias | 1 |

Los datos sucios del catálogo («gd promo», «PIzza Personal», «jamon», «Pizza personal» en $0.00) no son de diseño: los lista el importador de la G1.

## Reglas de interfaz

1. **Una acción primaria por pantalla.** En Venta es «Cobrar $X». Guardar como comanda es secundaria. Imprimir o no el ticket es una casilla del cobro (encendida por omisión), no un botón aparte.
2. **El método de pago se elige al cobrar**, con un control segmentado neutro (ícono y texto) en el que el elegido lleva el acento. Los métodos no tienen color propio. Pago mixto: se agrega otro pago en el mismo diálogo.
3. **El color significa siempre lo mismo** (ver Paleta). El naranja es solo para la acción primaria, lo seleccionado y la navegación activa.
4. **Destruir o desactivar nunca va junto a editar.** Desactivar vive dentro del formulario, abajo y separado, con confirmación. En las listas, todo el renglón abre la ficha.
5. **Modificadores como mosaicos, no como casillas:** mínimo 56 px de alto, 16 px entre ellos, en 2 columnas en el celular y 3 en la caja y el iPad. Elegido = borde y fondo de acento con palomita. Especialidades primero, con «Elige una o varias (mitad y mitad)» y el contador «2 de 3 gratis · la extra $X». Pie fijo con el importe.
6. **Etiquetas siempre visibles** en los formularios (arriba del campo); el placeholder solo da un ejemplo.
7. **Formulario de producto en secciones:** Datos, Precio, Especialidades y Envío. «Cobra envío» apagado por omisión. Especialidades es condicional (ver Menú).
8. **Productos:** nombre y precio mandan. La imagen es un recuadro de 1:1 a la izquierda o arriba, nunca más de un tercio de la tarjeta.
9. **Formatos de México:** «sáb 19 dic 2026» (en minúscula), «$1,250.00», horas de 12 h con a. m. y p. m.
10. **Íconos de interfaz: un solo set** (Lucide, trazo 2 px, 20–24 px), con texto salvo buscar, cerrar y menú. Los emoji solo identifican comida (categorías y productos), nunca como ícono de interfaz.
11. **Nada roba el foco** (`AGENTS.md`): avisos con `role=status`, sin modales mientras se escribe.
12. **El foco se ve:** contorno de 2 px en `text`. «Elegido» usa `accent-text`, así que nunca se confunden.
13. **Los avisos dentro de un formulario tienen tres tipos:** información (ícono neutro), aviso y error. El de aviso es solo para algo que conviene revisar.

### Venta y cobro

- **Entrega:** «Comer aquí», «Pasa a recoger» o «Domicilio». Solo domicilio lleva zona y «Dirección o referencia (opcional)».
- **Comer aquí** pide un solo dato, «Mesa o nombre», en texto libre. Ese nombre, y ningún otro, se ve en la lista, el detalle y la venta.
- **El botón secundario dice lo que guarda:** «Guardar mesa», «Guardar encargo» o «Guardar comanda».
- **«Vaciar»** solo existe en pedidos sin guardar. No pregunta: vacía y ofrece «Deshacer» en el aviso.
- **Cambio:** tras cobrar en efectivo, el panel del pedido muestra «Cambio $X» en 40 px hasta que se toca el siguiente producto. El aviso solo dice «Pedido N cobrado».
- **«Imprimir ticket»** es solo el ticket del cliente. La orden de cocina de un pedido nuevo sale siempre.
- **El envío** es un renglón sin cantidad.

### Comandas y encargos

- **Una sola lista** con mesas, comandas y encargos: «Ahora», «Encargos de hoy» y «Próximos encargos». Con el filtro «Encargos», los próximos van por día: «Mañana, lun 14 dic». Los atrasados van primero en «Encargos de hoy».
- **Pedidos de otro día:** llevan su fecha junto al número, en la lista y en el detalle: «Pedido 12 · vie 18 dic». El folio se repite cada día.
- **Buscar** mira en todos los grupos, por nombre o por folio. Con un folio salen todos los que lo tengan.
- **«Imprimir» es un menú:** «Imprimir cuenta» no cobra, y el papel dice «CUENTA, no es comprobante de pago». «Reimprimir cocina» saca la orden completa.
- **Encargos:** nunca se imprimen solos en cocina. El día de la entrega, o al guardarlos si son para hoy, llevan el recordatorio «Mandar a cocina» en la lista y en el detalle. Ya mandados, queda «Reimprimir cocina».
- **Cobrar el saldo** trae la casilla «Marcar como entregado», marcada si la entrega es hoy o ya pasó. Se desactiva si el pago no cubre todo. Si no se ha mandado a cocina, el diálogo lo avisa. El aviso del cobro trae «Deshacer» para la entrega.
- **Cambio:** tras cobrar un saldo en efectivo, queda en grande en el panel hasta elegir otro pedido.
- **Orden en espera o atorada:** el detalle lo dice y no ofrece ningún botón de cocina.
- **Editar un pedido guardado:** cocina recibe solo lo que cambió, marcado «AGREGADO» o «QUITADO». Cobrar sin guardar también guarda y manda a cocina lo agregado. «Volver» con cambios pregunta «Tienes cambios sin guardar»: «Guardar y mandar a cocina» o «Descartar cambios». La pestaña «Comandas» pregunta lo mismo; las demás no pierden la edición. Lo nuevo dice «Agregado, sin mandar a cocina» y lo cambiado, «Cambiado, sin mandar a cocina». Si el papel del cambio no salió, el detalle dice «A cocina le falta el último cambio», con «Reimprimir cocina».
- **Cancelar con pagos:** se elige cómo devolver, por el método original (por omisión) o en efectivo. Si es en efectivo, el aviso dice «Saca $X del cajón» y se queda hasta cerrarlo. El motivo es obligatorio. También dice «Se restan del corte de hoy.», con cualquier método; igual al editar por debajo de lo pagado.

### Caja abierta y corte

- **Abrir caja** pregunta «¿Con cuánto efectivo abres la caja?» y acepta $0.00. En el corte es el renglón «Fondo inicial». El campo empieza vacío: $0.00 se escribe.
  - **Cambia frente a Figma (E3a):** no tapa Venta al empezar, porque tomar pedidos no mueve dinero. Con la caja cerrada sale al tocar «Cobrar» o al devolver, en un diálogo que luego sigue con el cobro, y como tarjeta en la pestaña Corte.
- **Pestaña «Corte»:** sale con cualquier permiso `caja.*`, para que quien solo registra gastos tenga dónde. Bajo la fecha dice quién abrió la caja y a qué hora. Si quedó abierta de otro día, «Cobrado hoy» pasa a «Cobrado desde el sáb 12 dic».
- **Entradas y salidas:** el tipo de salida es «Gasto», «Sueldo» o «Retiro»; «Gasto» viene elegido. Debajo de las tarjetas hay una lista con lo registrado, que Figma no tiene, para ver si un gasto ya se anotó.
- **«Cuenta el efectivo»:** empieza con el botón «Empezar a contar», que abre el cajón; después sale el campo. Figma no tiene ese paso: ahí el cajón abría al cerrar, y hacía falta la llave para contar (ADR-017). Por eso la confirmación ya no dice «se abre el cajón».
- **Diferencia:** «Faltan» en `danger`, «Sobran» en `warning` y «Cuadra» en `success`, cada uno con su ícono. Al cerrar, el aviso la repite y se queda hasta cerrarlo, salvo que cuadre.
- **«Cortes anteriores»:** tampoco está en Figma. Es un botón en el encabezado de Corte, solo con `caja.verEsperado`. Los últimos 60; al tocar uno sale su detalle en un diálogo, con «Reimprimir».
- **«Por cobrar»** va aparte y nunca se suma al ingreso.
- **Corte ciego:** solo lo contado y «La diferencia la revisa quien tenga permiso», también al confirmar el cierre.

### Ventas

Figma no la tiene (E4a). Usa la lista y el panel de Comandas.

- **Pestaña «Ventas»,** solo con `venta.verDelDia`. Va después de Corte, lejos de «Venta» y con otro ícono, porque se parecen.
- **Arriba:** día anterior, fecha, día siguiente, «Hoy» y el buscador, que mira todos los días.
- **Izquierda:** el dinero del día, con cobrado, reembolsos y lo que queda por método; debajo, «Pedidos del día» y «De otro día, con pagos de este», del más nuevo al más viejo. Al buscar, solo «De todos los días»: los 50 más nuevos, y avisa si hay más.
- **Derecha:** renglones, pagos (cuándo, quién y en qué caja), papeles y, si se canceló, el motivo.
- **Botones:** «Imprimir» trae el ticket y, según su estado, la cocina. «Cancelar pedido» va abajo y aparte, solo en los cerrados. Uno abierto lleva «Ver en Comandas».
- **Corregir un pago (E4b):** se toca el pago, que lleva el lápiz si se puede. El diálogo pide el método y el motivo, y dice qué cambia: lo esperado de la caja, o que su corte ya está cerrado y no cambia. Después, el pago dice cómo era, cuándo, quién y por qué, y el día avisa «1 pago se corrigió después de su corte: el papel dice otra cosa».

### Marco de la caja

- **Barra de estado**, siempre visible abajo: sucursal, impresora («Impresora conectada» o «Impresora desconectada», con punto de color y texto; no dice «lista» porque la caja no sabe si hay papel, ADR-015), el lugar reservado para la nube y la hora con la fecha.
- **Menú de usuario:** al tocar el nombre en la barra lateral salen «Cambiar usuario» y «Cambiar contraseña». «Cambiar usuario» cierra la sesión y regresa a Entrar; nada cierra la app. No hay «Cerrar sesión» aparte: hacía lo mismo (E1a).

### Menú (catálogo)

- **Nada se borra, se desactiva.** «Ver desactivados» los muestra.
- **Especialidades en el formulario de producto** solo aparece si su categoría tiene un grupo de especialidades. Sin categoría: «Elige la categoría para ver sus opciones».
- **Un grupo de especialidades por categoría, máximo.** Si ya existe, la casilla «Es de especialidades» sale deshabilitada y dice por qué.
- **Una especialidad no lleva precio:** se cobra el precio de especialidad extra de cada producto. Los extras sí llevan el suyo.
- **El grupo se llama igual en todas partes** («Extras»), y su categoría va como dato aparte.
- **Categoría:** nombre y un emoji de una rejilla de 24.

### Monitor

- **No cobra:** toma la orden y la envía. El botón lleva el nombre corto de la sucursal: «Enviar a Centro».
- **Estados de una comanda:** «Enviando a la caja», «En espera: la caja no está conectada» (más de 2 min sin latido; se conserva y se aplica cuando la caja vuelve), «Recibida · Pedido N», «Cobrada · Pedido N» y «No pasó: motivo», con «Corregir y enviar».
- **Sin conexión:** «Enviar» se deshabilita y la orden sigue en pantalla. Se guarda en el teléfono y sobrevive a cerrar la app (F6).
- **Detalle:** toda la tarjeta lo abre. «Cancelar comanda» va abajo y aparte, con motivo; pide `comanda.cancelar` y que la caja aún no la haya cobrado.
- **«Agregar a esta mesa»:** solo en comandas recibidas de Comer aquí. Abre Tomar orden con la mesa ya elegida, se envía con «Agregar a Mesa 3» y cocina recibe solo lo agregado.
- **iPad:** la orden o el detalle siempre van al lado. En el celular son una pantalla aparte.
- **Menú de usuario:** «Cambiar contraseña» y «Cerrar sesión».

## Imágenes de productos

- Cada producto puede llevar **su propia** foto; si no tiene, se ve el emoji de su categoría sobre un recuadro neutro. Una misma foto en varios productos es justo lo que hoy no deja distinguirlos.
- Todas iguales en formato: cuadradas (1:1), el platillo centrado y fondo liso. main las recorta y las guarda a 512 px.
- Se guardan en la caja y viajan a la nube con los datos maestros (F3). El campo de foto llega cuando haya dónde sincronizarla; el emoji llega en la D1b.

## Paleta (final)

La caja usa el tema oscuro y el monitor, el claro. Los dos tienen los mismos tokens.

| Token | Oscuro | Claro | Uso |
|---|---|---|---|
| `bg` | `#14100D` | `#FAF7F4` | Fondo de la app y de los campos |
| `surface` | `#1F1915` | `#FFFFFF` | Tarjetas, diálogos y paneles |
| `surface-raised` | `#2A221D` | `#F1EBE5` | Avisos, menús y recuadro de la imagen |
| `control` | `#2A221D` | `#FFFFFF` | Botón secundario, chip y mosaico sin elegir |
| `control-hover` | `#342A24` | `#F1EBE5` | Control o renglón con el puntero encima |
| `border` | `#3A302A` | `#E2D9D1` | Separadores y contorno de tarjetas |
| `border-strong` | `#857669` | `#877A70` | Contorno de todo lo que se toca |
| `text` | `#F5EFE9` | `#1A1411` | Texto principal y contorno de foco |
| `text-muted` | `#B8ADA3` | `#6B6058` | Texto secundario |
| `text-subtle` | `#A0948A` | `#70655C` | Ejemplos dentro de un campo y lo deshabilitado |
| `accent` | `#E8743B` | `#E8743B` | Relleno de la acción primaria |
| `accent-hover` | `#F08954` | `#F08954` | Primaria con el puntero encima |
| `on-accent` | `#1A0F08` | `#1A0F08` | Texto sobre `accent` |
| `accent-text` | `#E8743B` | `#B83C0A` | Borde, ícono y palomita de lo elegido |
| `accent-subtle` | `#3D2418` | `#FDEBDF` | Fondo de lo elegido y de la navegación activa |
| `success` | `#4CB782` | `#1B7046` | Pagado, recibida, impresora conectada, cuadra |
| `danger` | `#F26A5F` | `#B91C1C` | Error, cancelar, desactivar, faltante |
| `warning` | `#E5B53A` | `#855600` | Aviso, por cobrar, con anticipo, en espera |
| `scrim` | `#000000` al 65 % | `#1A1411` al 60 % | Velo detrás de un diálogo |

**Contraste.** Medido con la fórmula de WCAG 2.1. Cada cifra es el peor caso sobre `bg`, `surface`, `surface-raised`, `control`, `control-hover` y `accent-subtle`. El mínimo es 4.5:1 para texto y 3:1 para contornos de control.

| Token | Oscuro | Claro |
|---|---|---|
| `text` | 12.2:1 | 15.4:1 |
| `text-muted` | 6.3:1 | 5.1:1 |
| `text-subtle` | 4.7:1 | 4.7:1 |
| `accent-text` | 4.6:1 | 4.8:1 |
| `success` | 5.5:1 | 5.1:1 |
| `danger` | 4.6:1 | 5.4:1 |
| `warning` | 7.3:1 | 5.3:1 |
| `border-strong` | 3.1:1 | 3.5:1 |
| `on-accent` sobre `accent` | 6.2:1 | 6.2:1 |

- **`border` no marca controles:** da menos de 1.5:1. Es solo para separar. Única excepción: el mosaico de producto y los renglones de lista (comandas y catálogo), como en Figma. Ahí el nombre y el importe ya dicen que se toca. El pago agregado también lo lleva, pero ahí solo separa: la fila no se toca, solo su «×».
- **Lo cuida una prueba:** `packages/ui/src/tokens/` calcula estos contrastes y falla si aparece un color fuera de los tokens.
- **Proporción:** 90 % neutros, 10 % acento.
- **Rojo, verde y naranja del logo** (`#FF2525`, `#55996F`, `#F7941D`) quedan para la marca (logo y ticket), no para estados.
- **Logo:** siempre sobre una placa clara de 64 px o más. Sus líneas negras se pierden en el tema oscuro.
- **Botones de peligro:** texto y borde `danger`, sin relleno rojo.
- **Nunca solo color:** cada estado lleva también texto, y casi siempre ícono.

## Tipografía y medidas (final)

Familia: Inter, con su forma de texto en todos los tamaños (`font-optical-sizing: none`), como en Figma. Números tabulares en todas las cifras. Los tamaños de 28, 32 y 40 llevan −1 % entre letras.

| Estilo | Tamaño / renglón | Peso | Uso |
|---|---|---|---|
| Título | 28 / 36 | Semibold | Título grande y totales del corte |
| Sección | 20 / 28 | Semibold | Título de pantalla, panel, tarjeta o diálogo |
| Texto | 16 / 24 | Regular o Semibold | Texto, botones, nombres e importes |
| Detalle | 13 / 16 | Regular o Semibold | Etiquetas de campo, detalles y estados |
| Total de la caja | 40 / 48 | Bold | Total, resta y cambio |
| Total del monitor | 32 / 40 | Bold | Total de la orden |

- **Espaciado:** 8 dentro de un grupo, 16 entre elementos, 24 o 32 entre grupos, 48 para separar bloques.
- **Radio:** 8 px en todo; 4 px en el cuadro de la casilla.
- **Controles:** 48 px de alto en la caja y el monitor. Mosaicos, 56 px o más. Íconos de 24 px, o de 16 px junto a un texto de detalle.
- **El borde no ocupa lugar:** lo elegido pasa de 1 a 2 px sin mover lo de alrededor.
- **Tamaños de referencia:** caja en 1366×768 y 1920×1080; monitor en 390×844, 360×800 y iPad vertical y horizontal. En 1366×768 quedan unos 656 px útiles: «Cobrar» siempre cabe ahí.

## Qué cambió contra la propuesta

| Propuesta | Final | Por qué |
|---|---|---|
| Un solo `border` | `border` y `border-strong` | `border` no llega a 3:1 y no servía para campos ni mosaicos |
| Lo elegido y la primaria, con el mismo naranja | `accent-subtle` y `accent-text` para lo elegido; `accent` para la primaria | Para no confundir «elegido» con «toca aquí» |
| `surface-raised` para hover y mosaicos | `control` y `control-hover` aparte | En el tema claro, un control es blanco y un aviso es gris |
| — | `accent-hover` y `scrim` | Faltaban para dibujar los estados y los diálogos |
| `danger #F0564A` | `#F26A5F` | El anterior no llegaba a 4.5:1 sobre `control-hover` ni `accent-subtle` |
| `accent-text` claro `#C2410C` | `#B83C0A` | El anterior bajaba a 4.4:1 sobre superficies elevadas |
| Tema claro a medias | Completo | Es el tema del monitor |
| 12 px entre mosaicos | 16 px | 12 no está en la escala y 16 evita errores de dedo |
| Total de 32 a 40 px | 40 en la caja y 32 en el monitor | Un valor fijo por dispositivo |
| Tipografía por decidir | Inter | Se lee bien a 13 px y se ve igual en todos los equipos |
| «12 dic 2026» | «sáb 19 dic 2026» | En los encargos importa el día de la semana |
| Especialidades siempre en el formulario | Solo si la categoría tiene ese grupo | Un refresco no lleva especialidades |

## Para la B2

Hecho en `@pos/ui`, salvo la revisión de los emoji en Windows. La fuente de los tokens es `packages/ui/src/tokens/tokens.ts`; la galería (`npm run gallery -w @pos/ui`) muestra los componentes.

- **Números tabulares:** Figma no los muestra (su API no deja activarlos). En `@pos/ui`, `font-variant-numeric: tabular-nums` en importes, cantidades y horas.
- **Emoji:** Figma muestra los de Noto; en la caja se verán los de Windows (Segoe UI Emoji). Hay que revisar ahí los 24 de la rejilla.
- **Casilla:** el cuadro mide 24 px, pero la casilla **con su etiqueta** es una sola área de 48 px de alto.
- **Inter va empaquetada** en la caja y en el monitor, sin pedirla a internet.
- **Horas y fechas sin partirse:** espacio duro en «2:35 p. m.» para que «m.» no baje solo de renglón.
- **Borde de 2 px sin mover nada:** con `outline` o `box-shadow`, no cambiando `border-width`.

## Pendiente

- Probar la paleta con la luz real de la pizzería y en un celular al sol.
- Validación de las pantallas con la familia, con el prototipo de Figma: hecha y aprobada (antes de la E1).
