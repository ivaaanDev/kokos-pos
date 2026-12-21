# Reglas del negocio

Borrador inicial, armado con el código de la v2 (`KokosPOS`, `main` en v2.3.0), su esquema (`docs/legacy/esquema-v2.sql`) y lo que Ivan decidió. Lo marcado **PENDIENTE** se confirma con el negocio antes de la tarea que lo necesita; el sistema se prepara para cualquiera de las respuestas.

## Decidido

- **Repo y nube nuevos:** la v2 sigue en producción sin cambios hasta el lanzamiento. Del Supabase de la v2 solo se migra el catálogo; tickets y gastos no se migran.
- **Quién toma órdenes:** hasta 5 personas a la vez, desde el monitor o desde la caja.
- **Métodos de pago:** efectivo, tarjeta y transferencia. Un pedido puede tener varios pagos: anticipo, pago mixto o cobro al entregar (ver «Pagos»).
- **Fecha de negocio:** `America/Mexico_City`.
- **Inventario y estadísticas:** llegan después del lanzamiento (etapas H e I).
- **Sucursales (ADR-012):** el negocio tendrá una segunda sucursal, sin fecha. Una sola caja por sucursal, también en temporada alta, cada una con su impresora y su corte. Por ahora, mismo menú y mismos precios en todas.
- **Quién opera hoy:** la familia (los dueños, Ivan y sus dos hermanos). Todos toman órdenes desde su celular; a veces desde un iPad o desde la PC de la caja. Todos cobran, pagan sueldos y gastos desde la caja y cortan caja.
- **Permisos personalizables:** pensados para cuando atienda personal que no es de la familia. La información sensible (corte, ventas del día, estadísticas, costos) solo la ve quien tenga el permiso.

## Sucursales

- Catálogo, precios, modificadores, usuarios y permisos son del negocio: los mismos en todas las sucursales.
- Las zonas de envío y sus costos son de cada sucursal.
- Cada sucursal tiene una caja, con su propio folio diario, sus impresoras y su corte.
- Una caja sin sucursal la pide antes que nada y no hace otra cosa hasta tenerla. Se elige una sola vez. El nombre es de 2 a 40 caracteres.
- El monitor elige a qué sucursal manda la comanda. Por omisión, la última que usó esa persona.
- **Desde el monitor** (no cobra):
  - Crear una comanda (`comanda.crear`). El botón dice a qué sucursal va («Enviar a Centro»).
  - Agregar a una comanda o mesa ya recibida (`comanda.crear`): cocina recibe solo lo agregado.
  - Cancelar una comanda que la caja aún no cobra (`comanda.cancelar`), con motivo.
  - Si la caja de la sucursal lleva más de 2 minutos sin latido, la comanda queda «En espera: la caja no está conectada» y se aplica cuando vuelve. Sin internet no se envía nada; la orden se queda guardada en el teléfono, aunque se cierre la app.
- Los reportes y estadísticas se ven por sucursal y del negocio completo (según permiso).
- **PENDIENTE:** precios distintos por sucursal (hoy no se necesitan; el modelo lo permitiría como excepción).

## Catálogo (así funciona en la v2 y se conserva)

- **Categorías:** nombre único y emoji. Se desactivan, no se borran.
- **Productos:** nombre, precio base, categoría, si cobra envío, cuántas especialidades incluye gratis y el precio de cada especialidad extra. Se desactivan, no se borran.
- **Fotos:** cada producto puede tener su propia foto, cuadrada y con el mismo estilo que las demás. Sin foto, se ve el emoji de su categoría (`docs/DISENO.md`, «Imágenes de productos»).
- **Modificadores:** pertenecen a un grupo (por ejemplo, Especialidades, Extras, Salsas) y aplican a los productos de una categoría. Cada uno tiene su precio extra (puede ser 0).
- **Nombres repetidos:** se rechazan solo dentro del mismo alcance, sin distinguir mayúsculas ni acentos: categorías en el negocio, productos y grupos en su categoría, modificadores en su grupo y zonas en su sucursal.
- **Regla de especialidades:** las primeras N especialidades de un producto son gratis (N = las que incluye el producto); cada una de más cuesta el precio de especialidad extra **del producto**, no el del modificador. Los modificadores de otros grupos cobran su propio precio.
- **Mitad y mitad (o más):** es una pizza con varias especialidades, y se registra eligiendo varias en el mismo renglón. Cuesta lo mismo que la regla de arriba: hoy van 3 gratis y cada una de más cuesta N, el precio de especialidad extra del producto. No importa el orden en que se eligen, porque todas las extra cuestan igual. La orden de cocina lista todas las especialidades del renglón.
- **Desactivar:** nada del catálogo se borra. Algo desactivado no acepta hijos nuevos (productos o grupos en una categoría, especialidades o extras en un grupo) y los que tiene se conservan. Para reactivar un producto o un grupo, su categoría debe estar activa; para reactivar un modificador, su grupo («Activa primero la categoría «Pizzas»»).
- **Lo que no cambia:** un grupo no cambia de categoría ni de «Es de especialidades» después de crearlo, y un modificador no cambia de grupo. Un producto sí cambia de categoría.
- **Especialidades en el catálogo:** cada categoría tiene, como máximo, un grupo de especialidades. Una especialidad no lleva precio (se guarda 0): se cobra el precio de especialidad extra de cada producto. Si un producto queda en una categoría sin grupo de especialidades, se guardan 0 gratis y $0.00 de extra.
- **Cambia en el repo nuevo:** en la v2 los productos y modificadores se enlazan a la categoría por su **nombre**, y el grupo de especialidades se reconoce por texto, con dos reglas distintas (igual a «Especialidades» en un lado, «contiene especialidad» en otro). En el repo nuevo todo se enlaza por id y el grupo lleva una bandera.

## Pedido

- **Datos:** nombre del cliente (por omisión «Mostrador»), tipo de servicio, zona de envío (solo en domicilio), nota general y notas por artículo.
- **Tipo de servicio:**
  - *Comer aquí:* se cobra al momento, o queda abierto como mesa y se cobra al final (como la «Mesa abierta» de la v2). La mesa se identifica con el nombre del cliente o de la mesa, en texto libre (por ejemplo, «Mesa 3»). **PENDIENTE:** ¿las mesas tienen número fijo, para elegirlas de una lista?
  - *Pasa a recoger.*
  - *Domicilio:* lleva zona de envío.
- **Envío:**
  - *Por viaje:* el costo de la zona se cobra una vez por pedido.
  - *Por artículo:* el costo se cobra por cada **pieza** que cobra envío, como en la v2: costo × la suma de las cantidades de los renglones que cobran envío. Ejemplo: Pizza Mega de $270 a «Fuera de zona», $50 por artículo → 1 Mega = $320; 2 Mega = $640, en uno o en dos renglones.
  - **Cambia:** en la v2 el envío se reparte dentro del precio de cada artículo, y eso redondea mal en reimpresiones y ediciones. En el repo nuevo el envío es un renglón propio del pedido.
- **Total:** suma de renglones más envío. Lo calcula main; la ventana nunca manda importes.
- **Folio:** en la v2 es `FYYYYMMDD-N`, y el ticket muestra solo N. Se conserva un folio corto por día. **Cambia:** en la v2 se calcula con un conteo y dos ventas simultáneas pueden chocar; en el repo nuevo se asigna dentro de la transacción. El folio es del día en que se toma el pedido; por eso la orden de cocina de un encargo dice también «Pedido el lun 14 dic 2026»: su número puede repetirse con uno de hoy.
- **Zonas:** son de cada sucursal (ADR-012).
- **Nota de domicilio (dirección o referencia):** va aparte de la nota general y sale en el ticket y en la orden de cocina. Nunca es obligatoria, en ninguna zona. Mucha gente solo manda su ubicación. La columna «requiere notas» de la v2 no se usaba y no se migra.

## Pagos

- **En la v2:** un pedido tiene un solo método de pago y se cobra completo. No hay anticipos, pago mixto ni «pagar al entregar».
- **En el repo nuevo, el pedido tiene un total y de 0 a n pagos.** Cada pago guarda:
  - el método (efectivo, tarjeta o transferencia) y el monto;
  - en efectivo, con cuánto pagó (lo recibido);
  - la hora, la caja, la sucursal y quién lo cobró.
- **Saldo** = total − lo pagado (pagos menos reembolsos). Lo calcula main.
- **Estado de pago** (se calcula, no se guarda):
  - «Por cobrar»: sin pagos.
  - «Con anticipo»: lo pagado es menor que el total.
  - «Pagado»: saldo 0 (también un pedido de $0.00).
- **Pagar al tomar la orden:** se cobra completo en ese momento, como la venta de la v2.
- **Al entregar:** aplica a domicilio y a mostrador. El pedido se guarda sin pagos y se cobra cuando se entrega. En domicilio, el repartidor cobra y el pago se registra cuando el dinero llega a la caja.
- **Pago mixto:** un cobro puede tener varios pagos (por ejemplo, parte en efectivo y parte con tarjeta). Se registran juntos, todos o ninguno.
- **Si un precio cambia con el cobro abierto:** no se cobra; la caja enseña el total nuevo para revisarlo con el cliente.
- **Comer aquí sin mesa ni nombre:** se puede cobrar completo. Si queda saldo, pide la mesa o el nombre, para encontrarlo después.
- **Pedido de $0.00:** no se cobra, se guarda. Su orden de cocina sale como la de cualquier pedido nuevo.
- **Cambio:** solo el efectivo da cambio (lo recibido menos el monto). El monto de un pago nunca pasa del saldo, con ningún método.
- **Anticipo:** un pago parcial.
  - En un encargo, el mínimo empieza en $100. Lo cambia el admin en Ajustes (`config.admin`); con $0.00 no hay mínimo. Si el total es menor, el mínimo es el total.
  - Con clientes en particular se puede aceptar menos: la caja avisa «Menos del mínimo», lo deja pasar y queda en la bitácora.
  - Otros pedidos también pueden recibir pagos parciales; el mínimo solo se revisa en encargos.
- **Encargos:** pedidos para otro día o para más tarde, con fecha y hora de entrega.
  - Se ven en una lista por fecha de entrega.
  - Siguen abiertos hasta que se entregan, aunque ya estén pagados; marcarlos como entregados es un toque.
  - Para entregar, el saldo debe ser 0. Se puede deshacer. Pide `comanda.crear`.
  - Un encargo atrasado sigue en «Encargos de hoy», al principio y con su fecha, hasta entregarlo o cancelarlo.
  - **Cocina de un encargo:** nunca se imprime sola, ni al guardarlo ni a una hora fija. El día de la entrega (o en ese momento, si es para hoy), el encargo aparece en «Encargos de hoy» con el recordatorio «Mandar a cocina», y alguien la manda con un toque. Ya mandada, el recordatorio desaparece y queda «Reimprimir cocina».
- **Cancelar un pedido con pagos:** se devuelve lo pagado. El reembolso se registra en la caja abierta del momento y resta de su corte, aunque el pago haya entrado en otro corte; ese corte no cambia. Pide motivo y permiso, y queda en la bitácora.
  - **Método del reembolso:** se elige al cancelar, entre el método original del pago y efectivo (por omisión, el original). Solo un reembolso en efectivo resta del efectivo del cajón; los de tarjeta o transferencia se hacen fuera del sistema y aquí quedan registrados. Uno en efectivo se devuelve en efectivo.
  - **Cada reembolso dice qué pago devuelve** y nunca pasa de lo que queda de él. Repetir la misma cancelación no devuelve dos veces.
  - **Avisa a cocina** con un papel «CANCELADO» si la orden ya salió o está en espera. Si nunca salió, o si el encargo ya se entregó, no se imprime nada. Una mesa no tiene «entregado»: el papel sale aunque ya se haya servido.
- **Editar un pedido con pagos:** si el nuevo total queda por debajo de lo pagado, la diferencia se devuelve como reembolso, con la misma regla: mismo permiso que cancelar y motivo obligatorio. Se devuelve del último pago hacia atrás, y cada pago elige su método o efectivo.
- **Precios al editar:** lo guardado conserva sus precios, aunque cambie su cantidad o el producto ya esté desactivado; la zona, también. Lo nuevo, sea producto, opción o zona, usa los de hoy. Tocar un producto agrega un renglón; no suma al guardado.
- **No se puede dejar un pedido sin renglones:** se cancela.
- **Corte:**
  - Cada pago cuenta en la caja y el día en que entró, por método. Un anticipo del lunes cuenta el lunes, aunque el encargo sea del sábado.
  - Los pedidos con saldo pasan a la siguiente caja. El corte los lista como «Por cobrar», sin contarlos como ingreso.
- **Ticket:**
  - Muestra cada pago con su método y «Pagado $X · Resta $Y». Con saldo, lo que falta sale en grande, «POR COBRAR $Y», para que el repartidor sepa cuánto cobrar. Sin pagos, sale solo «POR COBRAR».
  - En efectivo dice «Recibido $X · Cambio $Y». Mientras falte saldo, cada pago dice «Anticipo». Un pago de otro día lleva su fecha.
  - Un encargo muestra su fecha y hora de entrega.
  - La reimpresión sale con los pagos que tenga en ese momento (misma función, ADR-005).
- **Ventas del día (`venta.verDelDia`):** el dinero de un día son los pagos y reembolsos registrados ese día, por método, sin importar de qué día es el pedido. Un reembolso resta el día en que se devolvió.
  - Va por día, no por caja: si una caja pasó de medianoche, no suma lo mismo que su corte.
  - La lista trae los pedidos tomados ese día y, aparte, los de otro día que se cobraron o se devolvieron ese día.
  - La búsqueda, por nombre o folio, mira todos los días. Un pedido que no es de hoy lleva su fecha.
  - Un pedido abierto se cobra, edita y entrega en Comandas; uno cerrado se cancela en Ventas, con la misma regla de arriba.
- **Corregir el método de pago** (`venta.metodoPago`, en Ventas): se corrige un pago, no el pedido completo. Pide motivo y queda en la bitácora. Solo cambia el registro: no mueve dinero, no abre el cajón y no pide caja abierta.
  - **Si su caja sigue abierta,** cambia lo esperado. Un pago en efectivo no se puede pasar a otro método si en la caja ya no hay registrado tanto efectivo.
  - **Si su corte ya se cerró,** también se puede: el corte y su papel no cambian, ni la caja abierta. Ventas enseña el método corregido y avisa que el papel dice otra cosa.
  - **De efectivo a otro método** se borra con cuánto pagó; queda en la corrección.
  - **No se corrige** un pago con algo devuelto, ni un reembolso.
- **Permisos:**
  - Registrar un pago: `venta.cobrar`. Basta para cobrar un pedido nuevo, sin `comanda.crear`.
  - Cancelar un pedido abierto: `comanda.cancelar`; uno ya pagado por completo: `venta.cancelar`. Uno de $0.00, `comanda.cancelar`.

## Estados del pedido

- **Abierto:** se puede editar. Es abierto mientras tenga saldo, o si es un encargo que aún no se entrega. Incluye las comandas y las mesas.
- **Cerrado:** saldo 0 y, si es encargo, ya entregado. Ya no se edita. Un pedido pagado completo al tomarlo se cierra en ese momento.
- **Cancelado:** en la v2 se cancela en cualquier momento, sin motivo ni permiso. **Cambia:** pide motivo y permiso, y queda en la bitácora. Si tenía pagos, se reembolsan (ver «Pagos»).

## Impresión (así funciona en la v2)

- **Orden de cocina de un pedido nuevo:** sale **siempre** (salvo los encargos, ver «Pagos»), se cobre con ticket, sin ticket o se guarde como comanda o mesa sin cobrar. **Cambia:** en la v2, una venta sin ticket no imprime cocina.
- **Ticket del cliente:** sale si está marcada la casilla «Imprimir ticket» del cobro (marcada por omisión).
- **Pedido guardado sin cobrar:**
  - Mesa y pasa a recoger: solo cocina.
  - Domicilio: cocina y el ticket «POR COBRAR», que se va con el repartidor.
  - Encargo: nada. Al tocar «Mandar a cocina» sale la orden y, si es a domicilio, también el ticket, con «POR COBRAR» si falta saldo.
- **Encargo sin anticipo:** se guarda, la caja avisa cuánto es el mínimo y queda en la bitácora.
- **Cajón:** abre cada vez que entra o sale efectivo.
  - **Cobro:** si lleva al menos un pago en efectivo, aunque sea mixto, con o sin ticket. Con tarjeta o transferencia solas, no. Un encargo con anticipo en efectivo y sin ticket no saca papel, pero sí abre el cajón.
  - **También** con un reembolso en efectivo y con entradas y salidas de efectivo.
  - **Al abrir la caja,** si el fondo es mayor que $0.00: entra el fondo. Con $0.00, no.
  - **Al empezar a contar en el cierre** («Cuenta el efectivo», con `caja.corte`): una sola vez por caja abierta, con su bitácora (`corte.contar`). Repetirlo no lo vuelve a abrir. El papel del cierre sale sin cajón, porque ya se abrió al contar.
  - **Nunca** con un pedido guardado sin cobrar, una cuenta o una reimpresión, tampoco la de un corte.
  - **No hay «Abrir cajón» sin venta:** se abre con la llave del dueño. Los casos de arriba no lo son: en todos entra o sale efectivo, o se cuenta para el corte.
  - Depende de la impresora: apagada, no abre, y sin papel abre hasta que se le pone. Mientras, hace falta la llave, que tiene el dueño. Si el trabajo esperó más de 14 segundos, sale sin abrirlo.
- **Si la impresora no responde:** la venta queda guardada y la caja avisa qué no salió. Lo que sigue espera su turno y nada se repite solo. «Cancelar impresión» descarta todo lo pendiente, para que no salga tarde ni abra el cajón.
  - **Sin papel o con la tapa abierta la caja no se entera:** no avisa ni puede cancelar. El ticket sale completo al arreglarla, con todo y cajón.
- **Emoji y signos raros** salen como palabras: «🚫 cebolla» se imprime «(no) cebolla». Uno desconocido sale «(emoji)», para que cocina pregunte.
- **Contenido del ticket del cliente:** nombre del negocio, tipo de servicio (comer aquí, pasa a recoger o domicilio), folio, fecha, cliente, zona, nota, cada artículo con sus especialidades y extras, total y pagos (ver «Pagos»).
- **Orden de cocina:** folio grande, cliente, domicilio o mesa, nota, artículos con sus modificadores, sin precios.
- **Todo papel de cocina de otro día lleva su fecha:** «PEDIDO DEL» y el día, en grande junto al folio, porque ese número puede ser también el de un pedido de hoy. Vale para «Mandar a cocina», «Reimprimir cocina», «CANCELADO» y «CAMBIO A UNA ORDEN». Los de hoy salen sin eso.
  - **En un encargo** la única fecha en grande es la de «ENCARGO PARA». La fecha del pedido va siempre en un renglón chico, «Pedido el lun 14 dic 2026», aunque sea de otro día.
- **Reimprimir ticket** (`venta.reimprimir`, desde Ventas): dice «REIMPRESIÓN», no imprime cocina ni abre el cajón. También sale el de un pedido cancelado. **Cambia:** sale de los datos guardados, con la misma función que la venta original.
- **Cobrar el saldo de un pedido guardado:** ticket según la casilla y cajón si entró efectivo. No repite la orden de cocina.
- **Imprimir cuenta** (`comanda.crear`): dice «CUENTA, no es comprobante de pago». No cobra ni abre el cajón.
- **Reimprimir cocina** (`venta.reimprimir`): desde Comandas o Ventas. También dice «REIMPRESIÓN». Solo si la orden ya salió, o si no se sabe (ADR-015).
- **Mandar a cocina** (`comanda.crear`): solo si la orden nunca salió, como la de un encargo o una que se canceló. Si está en espera o atorada, ninguna de las dos se puede.
- **Pedido cancelado:** cualquiera de sus papeles dice «CANCELADO» y no pide cobrar.
- **Editar una comanda o mesa:** la v2 reimprime en cocina la comanda **completa**. **Cambia:** cocina recibe solo lo nuevo o lo cambiado, marcado en grande «AGREGADO» o «QUITADO», con el folio y la mesa o el cliente, para que no se cocine dos veces. Si solo cambian los datos (mesa, entrega, hora o nota), sale «CAMBIO». En un domicilio ya mandado, si cambió lo que resta, sale otro ticket. «Reimprimir cocina» sigue sacando el pedido completo. Cobrar una mesa o comanda con cambios sin guardar también los guarda y manda a cocina lo agregado; salir con cambios sin guardar pregunta antes.
- **Una sola impresora:** hoy el ticket del cliente y la orden de cocina salen en la misma térmica de 80 mm, en un trabajo con dos cortes (sin ticket, solo cocina y un corte).
- **Corte:** se imprime con espacio para las firmas de quien entrega y quien recibe. No abre el cajón: ya se abrió al contar.

## Caja y corte

- **En la v2:** el corte es por día. Cuenta los tickets cobrados (sin cancelados ni abiertos), los ingresos en efectivo y los digitales, y los gastos del día. Efectivo en cajón = efectivo − gastos. No hay efectivo inicial ni efectivo contado.
- **Gastos (v2):** descripción y monto; se borran lógicamente.
- **Corte por caja:** cada caja (una por sucursal) tiene su corte. Lo cierra quien tenga `caja.corte`; hoy, cualquiera de la familia.
- **Por caja abierta, no por día:** va desde que se abre hasta que se cierra. Si quedó abierta de ayer no bloquea nada; la pantalla dice desde cuándo. Puede haber varios cortes en un día, pero solo una caja abierta a la vez.
- **Fondo inicial:** al abrir la caja se captura el efectivo inicial; puede ser $0.00. Es el primer renglón del efectivo esperado.
- **Con la caja cerrada** se puede todo lo que no mueve dinero: guardar, editar, mandar a cocina, entregar y cancelar un pedido sin pagos.
  - Cobrar y devolver piden la caja abierta, con cualquier método. Al tocar «Cobrar», o al cancelar o editar con reembolso, la caja ofrece abrirla ahí mismo y luego sigue, sin perder el pedido.
  - Sin `caja.abrir`: «La caja está cerrada. Pide a alguien con permiso que la abra.»
- **Efectivo esperado** = fondo inicial + cobrado en efectivo − reembolsos en efectivo + entradas − salidas. Tarjeta y transferencia no lo mueven.
- **Entradas y salidas:** monto mayor que $0.00 y motivo obligatorio (hasta 120 caracteres). Una salida lleva además su tipo: Gasto, Sueldo o Retiro. No se editan ni se borran: un error se corrige con el movimiento contrario.
- **No sale más efectivo del que debe haber:** una salida o un reembolso en efectivo mayor que lo esperado se rechaza y pide registrar primero una entrada. Cuánto hay solo lo ve quien tiene `caja.verEsperado`.
- **Pagos de antes de la E3a:** no tienen caja y no cuentan en ningún corte. Si se devuelve uno, ese reembolso sí va en la caja abierta.
- **Cierre:** se cuenta el efectivo, la caja dice cuánto falta o sobra y pide confirmar. Cerrado ya no cambia: queda una foto con lo cobrado por método, el efectivo, las entradas y salidas, y cada pedido por cobrar con su saldo.
  - Cancelar después un pedido ya cortado no toca esa foto: el reembolso resta en la caja abierta de ese momento.
  - Al cerrar sale el papel y se hace un respaldo. Si alguno falla, el corte sigue cerrado y la caja lo avisa.
  - Cerrar no obliga a abrir otra caja: se abre cuando haga falta.
- **Cortes anteriores** (`caja.verEsperado`): los últimos 60, con su detalle y «Reimprimir», que dice «REIMPRESIÓN» y no abre el cajón.
- **Corte ciego (opcional, para personal):** quien tiene `caja.corte` pero no `caja.verEsperado` captura el efectivo contado sin ver lo esperado ni la diferencia; esos los ve quien sí tiene el permiso. En la pestaña Corte tampoco ve lo cobrado, los movimientos ni el importe por cobrar: solo cuántos pedidos faltan. Su papel sale igual: lo contado, cuántos pedidos faltan por cobrar y las firmas. A la familia no se le aplica. Quien también tenga `venta.verDelDia` ve lo cobrado en efectivo en Ventas y puede deducir lo esperado: para un corte ciego de verdad no se le da ese permiso.
- **Corregir el método de pago:** en la v2 se cambia desde el historial con un clic. **Cambia:** pide permiso y queda en la bitácora.

## Usuarios y permisos

- **En la v2:** un solo PIN maestro protege Reportes, Inventario y Configuración, y se valida en la pantalla.
- **En el repo nuevo:**
  - Usuario y contraseña por persona (scrypt), de 8 a 64 caracteres (lo que pedirá Supabase Auth en la F4), y bloqueo de 5 minutos tras 5 intentos fallidos. El bloqueo se cuenta en cada caja.
  - Para entrar se toca el nombre (botones grandes) y se escribe la contraseña. Una contraseña que puso el admin es temporal: hay que cambiarla al entrar.
  - Los usuarios son del negocio: el mismo usuario entra en cualquier caja (ADR-013).
  - Nunca se borran, solo se desactivan.
  - El negocio no se queda sin un admin activo, y nadie se desactiva ni se cambia el rol a sí mismo.
- **Roles:**
  - `admin`: tiene todos los permisos y no se le pueden quitar.
  - `personal`: tiene los permisos que el admin le marque, uno por uno.
- **Catálogo de permisos** (vive en `@pos/core`, `permissions.ts`; nombres fijados en la A3):

| Permiso | Qué permite | `personal` nuevo |
|---|---|---|
| `comanda.crear` | Tomar órdenes en la caja o el monitor | Sí |
| `comanda.cancelar` | Cancelar una comanda abierta | Sí |
| `venta.cobrar` | Cobrar | Sí |
| `venta.reimprimir` | Reimprimir ticket u orden de cocina | Sí |
| `caja.abrir` | Abrir la caja | Sí |
| `caja.entrada` / `caja.salida` | Meter o sacar efectivo con motivo (gastos, sueldos) | Sí |
| `caja.corte` | Cerrar el corte con el efectivo contado | No |
| `caja.verEsperado` | Ver lo esperado y la diferencia del corte | No |
| `venta.verDelDia` | Ventas del día con sus totales | No |
| `venta.cancelar` | Cancelar una venta ya cobrada | No |
| `venta.metodoPago` | Corregir el método de pago | No |
| `reportes.ver` | Estadísticas por sucursal y del negocio | No |
| `catalogo.editar` | Productos, precios, modificadores y zonas | No |
| `inventario.ver` / `inventario.ajustar` | Inventario (etapa H) | No |
| `usuarios.admin` | Usuarios y permisos | Nunca: solo admin |
| `config.admin` | Impresoras, sucursales, nube, respaldos y Diagnóstico | Nunca: solo admin |

- **Solo admin:** `usuarios.admin` y `config.admin` no se le pueden dar a un `personal` (con `usuarios.admin` podría crear un admin). La pantalla no los ofrece y main rechaza la petición aunque la ventana los mande; si aparecen en la base, no cuentan.

- **Configuración inicial sugerida:**
  - Los dueños e Ivan: `admin`.
  - Los hermanos: `personal`, con todo lo de operación más `caja.corte`, `caja.verEsperado`, `venta.verDelDia` y `venta.cancelar`.

  Es configuración, no código: se ajusta desde la pantalla de usuarios.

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
- Imágenes de categoría en Supabase Storage. **Decidido (B):** las categorías llevan emoji y cada producto su foto opcional, guardada en la caja y sincronizada con los datos maestros (F3).
