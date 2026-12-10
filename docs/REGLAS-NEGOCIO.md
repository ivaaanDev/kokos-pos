# Reglas del negocio

Borrador inicial, armado con el código de la v2 (`KokosPOS`, `main` en v2.3.0), su esquema (`docs/legacy/esquema-v2.sql`) y lo que Ivan decidió. Lo marcado **PENDIENTE** se confirma con el negocio antes de la tarea que lo necesita; el sistema se prepara para cualquiera de las respuestas.

## Decidido

- **Repo y nube nuevos:** la v2 sigue en producción sin cambios hasta el lanzamiento. Del Supabase de la v2 solo se migra el catálogo; tickets y gastos no se migran.
- **Quién toma órdenes:** hasta 5 personas a la vez, desde el monitor.
- **Métodos de pago:** efectivo, tarjeta y transferencia.
- **Fecha de negocio:** `America/Mexico_City`.
- **Inventario y estadísticas:** llegan después del lanzamiento (etapas H e I).

## Catálogo (así funciona en la v2 y se conserva)

- **Categorías:** nombre único, emoji e imagen opcional. Se desactivan, no se borran.
- **Productos:** nombre, precio base, categoría, si cobra envío, cuántas especialidades incluye gratis y el precio de cada especialidad extra. Se desactivan, no se borran.
- **Modificadores:** pertenecen a un grupo (por ejemplo, Especialidades, Extras, Salsas) y aplican a los productos de una categoría. Cada uno tiene su precio extra (puede ser 0).
- **Regla de especialidades:** las primeras N especialidades de un producto son gratis (N = las que incluye el producto); cada una de más cuesta el precio de especialidad extra **del producto**, no el del modificador. Los modificadores de otros grupos cobran su propio precio.
- **Cambia en el repo nuevo:** en la v2 los productos y modificadores se enlazan a la categoría por su **nombre**, y el grupo de especialidades se reconoce por texto, con dos reglas distintas (igual a «Especialidades» en un lado, «contiene especialidad» en otro). En el repo nuevo todo se enlaza por id y el grupo lleva una bandera.

## Pedido

- **Datos:** nombre del cliente (por omisión «Mostrador»), zona de envío opcional, nota general y notas por artículo.
- **Envío:**
  - *Por viaje:* el costo de la zona se cobra una vez por pedido.
  - *Por artículo:* el costo se cobra por cada artículo que cobra envío.
  - **Cambia:** en la v2 el envío se reparte dentro del precio de cada artículo, y eso redondea mal en reimpresiones y ediciones. En el repo nuevo el envío es un renglón propio del pedido.
- **Total:** suma de renglones más envío. Lo calcula main; la ventana nunca manda importes.
- **Folio:** en la v2 es `FYYYYMMDD-N`, y el ticket muestra solo N. Se conserva un folio corto por día. **Cambia:** en la v2 se calcula con un conteo y dos ventas simultáneas pueden chocar; en el repo nuevo se asigna dentro de la transacción.
- **Zonas con «requiere notas»:** la columna existe en la v2, pero la app no la usa. **PENDIENTE:** ¿esa zona debe exigir una nota (dirección o referencia) para enviar el pedido?

## Estados del pedido

- **Abierto** (comanda o mesa): se puede editar y se cobra después, eligiendo el método de pago en ese momento.
- **Cobrado.**
- **Cancelado:** en la v2 se cancela en cualquier momento, sin motivo ni permiso. **Cambia:** pide motivo y permiso, y queda en la bitácora. **PENDIENTE:** cancelar una venta de un corte ya cerrado: ¿se registra como reembolso en la caja abierta, como en Mostrador?

## Impresión (así funciona en la v2)

- **Venta nueva con ticket:** imprime el ticket del cliente y la orden de cocina, y abre el cajón. **PENDIENTE:** en la v2, una venta **sin** ticket tampoco imprime la orden de cocina. ¿Es correcto?
- **Ticket del cliente:** nombre del negocio, tipo de servicio (domicilio o pasan a recoger), folio, fecha, cliente, zona, nota, cada artículo con sus extras cobrados, total y método de pago.
- **Orden de cocina:** folio grande, cliente, domicilio o mesa, nota, artículos con sus modificadores, sin precios.
- **Reimprimir ticket:** dice «REIMPRESIÓN» y no imprime cocina. **Cambia:** sale de los datos guardados, con la misma función que la venta original.
- **Reimprimir cocina:** desde el historial.
- **Editar una comanda:** la v2 reimprime en cocina la comanda **completa**. **PENDIENTE:** ¿cocina debe recibir solo lo agregado o cambiado?
- **Corte:** se imprime con espacio para las firmas de quien entrega y quien recibe, y abre el cajón.

## Caja y corte

- **En la v2:** el corte es por día. Cuenta los tickets cobrados (sin cancelados ni abiertos), los ingresos en efectivo y los digitales, y los gastos del día. Efectivo en cajón = efectivo − gastos. No hay efectivo inicial ni efectivo contado.
- **Gastos (v2):** descripción y monto; se borran lógicamente.
- **Propuesta para el repo nuevo (como Mostrador):** apertura con efectivo inicial, entradas y salidas con motivo (los gastos pasan a ser salidas), corte con efectivo contado, diferencia y foto que no cambia después. **PENDIENTE:** confirmarlo con el negocio, junto con quién puede cerrar el corte.
- **Corregir el método de pago:** en la v2 se cambia desde el historial con un clic. **Cambia:** pide permiso y queda en la bitácora.

## Usuarios

- **En la v2:** un solo PIN maestro protege Reportes, Inventario y Configuración, y se valida en la pantalla.
- **En el repo nuevo:** usuario y contraseña por persona, bloqueo tras 5 intentos y permisos de un solo catálogo.
- **PENDIENTE:** roles exactos. Propuesta: admin (el dueño), cajero y quien toma órdenes (solo crea y consulta sus comandas desde el monitor). ¿Quien toma órdenes también puede cobrar o cancelar?

## Inventario de materia prima (etapa H)

- **Insumos:** cada uno con su unidad base (gramos, mililitros o piezas) y sus presentaciones con su equivalencia (costal, caja, bolsa).
- **Entradas:** llegan varias veces por semana. Se registran desde la caja y desde el monitor, con el costo de esa entrada. El costo vigente de un insumo es el de su última entrada.
- **Recetas:** por producto y por cada modificador (una pizza con tres especialidades consume más). Tienen versiones con fecha de inicio porque cambian con la temporada (harina y temperatura). Cada venta guarda qué versión usó.
- **Refrescos y similares:** receta de 1 a 1; el conteo debe cuadrar exacto.
- **Conteo físico:** una vez por semana, el día del reporte. La diferencia contra lo esperado es merma, o una receta desajustada.
- **Reporte semanal:** de lunes a domingo, por insumo: inicial + entradas − consumo = esperado, contra lo contado.

## Estadísticas (etapa I)

- **Primeras a mostrar:** ventas por hora, por producto, por persona que tomó la orden y por método de pago, en la caja y en el monitor. Se afinan con el dueño antes de empezar.

## Fuera del repo nuevo (existía en la v2)

- Tabla `configuracion` (clave/valor): está en el esquema, pero el código no la usa.
- Estados de cocina (Recibido, Preparando, Listo): aparecen en el README viejo, pero la app ya no los usa. **PENDIENTE:** ¿se quiere pantalla de cocina, o basta la orden impresa?
- Imágenes de categoría en Supabase Storage. **PENDIENTE:** se decide en el rediseño (etapa B) si se conservan y dónde se guardan.
