# Diseño · Koko's POS

Base de la etapa B. Sale de la auditoría de la v2 (10 capturas de la caja y del celular, 12 de diciembre de 2026), hecha con las guías *Cimientos de UI* (7 principios) y *Cimientos de UX* (10 heurísticas de Nielsen). Los tokens finales viven en `@pos/ui`; este documento dice qué significan y por qué.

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
5. **Modificadores como mosaicos, no como casillas:** mínimo 56 px de alto, 12 px entre ellos, en 2 columnas en el celular y 3 o 4 en la caja. Elegido = borde y fondo de acento con palomita. Especialidades primero, con contador «2 de 3 gratis · la extra $X». Pie fijo con el importe.
6. **Etiquetas siempre visibles** en los formularios (arriba del campo); el placeholder solo da un ejemplo.
7. **Formulario de producto en secciones:** Datos, Precio, Especialidades y Envío. «Cobra envío» apagado por omisión.
8. **Productos:** nombre y precio mandan. La imagen es un recuadro de 1:1 a la izquierda o arriba, nunca más de un tercio de la tarjeta.
9. **Formatos de México:** «12 dic 2026», «$1,250.00», horas de 12 h con a. m. y p. m.
10. **Íconos de interfaz: un solo set** (Lucide, trazo 2 px, 20–24 px), con texto salvo buscar, cerrar y menú. Los emoji solo identifican comida (categorías y productos), nunca como ícono de interfaz.
11. **Nada roba el foco** (`AGENTS.md`): avisos con `role=status`, sin modales mientras se escribe.

## Imágenes de productos

- Cada producto puede llevar **su propia** foto; si no tiene, se ve el emoji de su categoría sobre un recuadro neutro. Una misma foto en varios productos es justo lo que hoy no deja distinguirlos.
- Todas iguales en formato: cuadradas (1:1), el platillo centrado y fondo liso. main las recorta y las guarda a 512 px.
- Se guardan en la caja y viajan a la nube con los datos maestros (F3). El campo de foto llega cuando haya dónde sincronizarla; el emoji llega en la D1b.

## Paleta (tema oscuro; propuesta)

Contrastes medidos con la fórmula de WCAG 2.1.

| Token | Valor | Uso | Contraste |
|---|---|---|---|
| `bg` | `#14100D` | Fondo de la app | — |
| `surface` | `#1F1915` | Tarjetas, diálogos, campos | — |
| `surface-raised` | `#2A221D` | Hover, mosaico sin elegir | — |
| `border` | `#3A302A` | Bordes y separadores | — |
| `text` | `#F5EFE9` | Texto principal | 16.6:1 sobre `bg` |
| `text-muted` | `#B8ADA3` | Texto secundario | 8.6:1 sobre `bg` |
| `text-subtle` | `#9C9087` | Detalles, etiquetas | 5.6:1 sobre `surface` |
| `accent` | `#E8743B` | Acción primaria, elegido, pestaña activa | 6.3:1 sobre `bg` |
| `on-accent` | `#1A0F08` | Texto sobre `accent` | 6.3:1 (blanco daba 3.0:1) |
| `success` | `#4CB782` | Cobrado, conectado, cuadra | 7.0:1 sobre `surface` |
| `danger` | `#F0564A` | Error, cancelado, faltante | 5.1:1 sobre `surface` |
| `warning` | `#E5B53A` | Aviso, pendiente, por cobrar | 9.9:1 sobre `bg` |

- **Proporción:** 90 % neutros, 10 % acento.
- **Rojo, verde y naranja del logo** (`#FF2525`, `#55996F`, `#F7941D`) quedan para la marca (logo y ticket), no para estados.
- **Botones de peligro:** texto `danger` sobre `surface` con borde, no relleno rojo.
- **Tema claro** (el celular a pleno sol): mismos tokens con `bg #FAF7F4`, `text #1A1411` (17:1), `text-muted #6B6058` (5.7:1) y `accent-text #C2410C` (4.9:1). Se define en la B1.

## Tipografía y espaciado (propuesta)

- **Escala:** 28 (título de pantalla) · 20 (sección) · 16 (texto) · 13 (detalle). Total del pedido y «Cobrar»: 32–40 Bold.
- **Pesos:** Semibold para títulos y Regular para lo demás; cifras con números tabulares.
- **Espaciado** en múltiplos de 8: 8 dentro de un grupo, 16 entre elementos, 24–32 entre grupos, 16–24 de padding en tarjetas.
- **Controles:**
  - Caja: 48 px de alto.
  - Celular: 48 px.
  - Mosaicos de producto y de modificador: 56 px o más.
  - Un solo radio para todo lo interactivo (8 px).

## Pendiente

- Probar la paleta con la luz real de la pizzería y en un celular al sol.
- Tipografía: la del sistema o una propia empaquetada (sin depender de internet).
- Validar con la familia las pantallas de la B1 antes de la etapa E.
