# C1 · Visita a la caja: qué probar y qué anotar

Sirve para cerrar el ADR-014. Hazla fuera del horario de venta: las pruebas abren el cajón y usan la impresora de la v2.

**Lleva:** el `.exe` del CI en una USB, un rollo de papel, un cronómetro (el celular) y esta hoja.

## 1. La PC

| Dato | Anota |
|---|---|
| Versión de Windows (Configuración › Sistema › Acerca de) | |
| Resolución de la pantalla (para la B1) | |
| Tamaño de la pantalla, en pulgadas (para la B1) | |
| ¿Es táctil? (para la B1) | |
| Escala de Windows: 100 %, 125 %, 150 %… (para la B1) | |
| Antivirus | |

## 2. La impresora

| Dato | Anota |
|---|---|
| Marca y modelo (etiqueta de abajo) | |
| Nombre en Windows | |
| Nombre y versión del driver (Propiedades › Opciones avanzadas) | |
| Conexión: USB, red o serie | |
| Corte en el driver: ¿por página, por documento o apagado? (Preferencias de impresión) | |
| Cajón en el driver: ¿antes, después o apagado? | |
| Tamaño de papel elegido en el driver | |

Toma foto de las preferencias del driver **antes** de cambiar algo. La v2 usa el mismo driver: al terminar, déjalo como estaba.

## 3. Los dos métodos

Instala el `.exe`, crea la sucursal y el admin, entra y abre Diagnóstico con Ctrl+Shift+D. En «Prueba de impresora», elige la impresora. Prueba cada método una vez y anota. Guarda los papeles: cada uno dice su método y su hora.

| Pregunta | A (driver) | C (RAW) |
|---|---|---|
| ¿Imprimió el ticket y la orden de cocina? | | |
| ¿Se lee bien «Piña, jamón, champiñón»? | | |
| ¿La regla de números salió en **un** renglón y termina en 8? | | |
| ¿El artículo largo bajó de renglón sin cortar palabras? | | |
| ¿«$1,250.00» quedó a la derecha, completo? | | |
| ¿Cortó **dos** veces? | | |
| ¿El corte respetó el texto, sin comerse renglones? | | |
| ¿El cajón abrió **una** vez, antes del primer corte? | | |
| Papel en blanco de sobra, en cm | | |
| Tiempo que dice la app, primera vez | | |
| Tiempo con cronómetro: del clic al segundo corte | | |
| Si falló: mensaje completo | | |

**Solo en C**, las tres líneas `ESC t`. ¿Cuáles salen con acentos bien?

| ESC t 2 CP850 | ESC t 16 CP1252 | ESC t 19 CP858 |
|---|---|---|
| | | |

Si en A no corta o no abre el cajón, activa esas opciones en las preferencias del driver, repite y anota qué cambiaste.

## 4. Repetición, foco y fallas

| Prueba | A (driver) | C (RAW) |
|---|---|---|
| Cinco seguidas: ¿salieron las cinco? Tiempo de cada una | | |
| Toca el botón y escribe de inmediato en el campo de arriba. ¿Se perdió alguna letra? | | |
| ¿Se vio una ventana o un parpadeo? | | |
| Impresora **apagada**: ¿qué dice la app? | | |
| Al encenderla, ¿salió sola el ticket pendiente? | | |
| **Sin papel**: ¿qué dice la app? ¿Salió al poner papel? | | |

Después de las pruebas con la impresora apagada o sin papel, **vacía la cola de Windows**. Si no, el ticket puede salir más tarde y abrir el cajón.

## 5. La v2 y lo pendiente de la A4

- [ ] La v2 imprime un ticket normal después de las pruebas (reimprime uno viejo).
- [ ] Las carpetas de la v2 no cambiaron (ADR-009).
- [ ] «Forzar caída» **no** aparece en Diagnóstico.
- [ ] Termina la app desde el Administrador de tareas y ábrela de inmediato: abre, y siguen los usuarios y la sucursal.

## 6. Al terminar

- [ ] Copia `%APPDATA%\KokosPOS\logs\main.log` a la USB: ahí está cada intento con su método, tiempo y resultado.
- [ ] Deja las preferencias del driver como estaban.
- [ ] Guarda los papeles impresos, o tómales foto.
- [ ] Con todo esto se llena el ADR-014, en la misma rama `feat/c1-impresion`.
