# C1 · Visita a la caja: qué probar y qué anotar

Sirve para cerrar el ADR-014. Hazla fuera del horario de venta: las pruebas abren el cajón y usan la impresora de la v2.

**Lleva:** el `.exe` del CI en una USB, un rollo de papel, un cronómetro (el celular) y esta hoja.

## 1. La PC

| Dato | Anota |
|---|---|
| Versión de Windows (Configuración › Sistema › Acerca de) | Windows 11 Home Single Language 26H2 |
| Resolución de la pantalla (para la B1) |1920x1080 |
| Tamaño de la pantalla, en pulgadas (para la B1) | |
| ¿Es táctil? (para la B1) | No|
| Escala de Windows: 100 %, 125 %, 150 %… (para la B1) |100 |
| Antivirus | Windows Defender|

## 2. La impresora

| Dato | Anota |
|---|---|
| Marca y modelo (etiqueta de abajo) | Genérica, 80 mm (driver POS80) |
| Número de serie | ML2-S2-MX-00427 |
| Nombre en Windows |POS80 |
| Nombre y versión del driver (Propiedades › Opciones avanzadas) |POS80 Driver |
| Conexión: USB, red o serie |usb |
| Corte en el driver: ¿por página, por documento o apagado? (Preferencias de impresión) |After one page |
| Cajón en el driver: ¿antes, después o apagado? | |
| Tamaño de papel elegido en el driver |80mm x 3276mm |

Toma foto de las preferencias del driver **antes** de cambiar algo. La v2 usa el mismo driver: al terminar, déjalo como estaba.

## 3. Los dos métodos

Instala el `.exe`, crea la sucursal y el admin, entra y abre Diagnóstico con Ctrl+Shift+D. En «Prueba de impresora», elige la impresora. Prueba cada método una vez y anota. Guarda los papeles: cada uno dice su método y su hora.

| Pregunta | A (driver) | C (RAW) |
|---|---|---|
| ¿Imprimió el ticket y la orden de cocina? | no|si |
| ¿Se lee bien «Piña, jamón, champiñón»? |no |si |
| ¿La regla de números salió en **un** renglón y termina en 8? |no | si|
| ¿El artículo largo bajó de renglón sin cortar palabras? |no |si |
| ¿«$1,250.00» quedó a la derecha, completo? |no | si|
| ¿Cortó **dos** veces? |no |si |
| ¿El corte respetó el texto, sin comerse renglones? |no |si |
| ¿El cajón abrió **una** vez, antes del primer corte? |no |si |
| Papel en blanco de sobra, en cm |no | Normal, sin desperdicio|
| Tiempo que dice la app, primera vez | | 1.2|
| Tiempo con cronómetro: del clic al segundo corte | 2.7| 0.7|
| Si falló: mensaje completo |No imprimio nada, solo saco papel en blanco con intento de impresion a la derecha | |

**Solo en C**, las tres líneas `ESC t`. ¿Cuáles salen con acentos bien?

| ESC t 2 CP850 | ESC t 16 CP1252 | ESC t 19 CP858 |
|---|---|---|
| Si| No|si |

Si en A no corta o no abre el cajón, activa esas opciones en las preferencias del driver, repite y anota qué cambiaste.

## 4. Repetición, foco y fallas

| Prueba | A (driver) | C (RAW) |
|---|---|---|
| Cinco seguidas: ¿salieron las cinco? Tiempo de cada una |0.9, .9,9,1,.9 |.6,.6,.7,.6,.7 |
| Toca el botón y escribe de inmediato en el campo de arriba. ¿Se perdió alguna letra? | | no|
| ¿Se vio una ventana o un parpadeo? | no|no |
| Impresora **apagada**: ¿qué dice la app? | |Que se envio |
| Al encenderla, ¿salió sola el ticket pendiente? | | si|
| **Sin papel**: ¿qué dice la app? ¿Salió al poner papel? | |que se envio en .6, si se envio, aunque salio con un ticket extra con caracteres raros arriba del nomnbre de la pizzeria |

Después de las pruebas con la impresora apagada o sin papel, **vacía la cola de Windows**. Si no, el ticket puede salir más tarde y abrir el cajón.

Nota mia: Ya no hice pruebas con A, ya que la impresion salia vacia, solo imprimia una linea a la derecha, con los principios de las palabras.
## 5. La v2 y lo pendiente de la A4

- [si ] La v2 imprime un ticket normal después de las pruebas (reimprime uno viejo).
- [no ] Las carpetas de la v2 no cambiaron (ADR-009).
- [Si ] «Forzar caída» **no** aparece en Diagnóstico.
- [sI SIGUEN ] Termina la app desde el Administrador de tareas y ábrela de inmediato: abre, y siguen los usuarios y la sucursal.

## 6. Al terminar

- [Listo] Copia `%APPDATA%\KokosPOS\logs\main.log` a la USB: ahí está cada intento con su método, tiempo y resultado.
- [Listo] Deja las preferencias del driver como estaban.
- [Listo] Guarda los papeles impresos, o tómales foto.
- [Aun no] Con todo esto se llena el ADR-014, en la misma rama `feat/c1-impresion`.
