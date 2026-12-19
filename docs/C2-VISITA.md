# C2 · Segunda visita a la caja: estado de la impresora y «Cancelar impresión»

Sirve para cerrar el ADR-015 y la C2. Hazla fuera del horario de venta: las pruebas abren el cajón y usan la impresora de la v2.

**Lleva:** el `.exe` del CI en una USB, un rollo de papel, un cronómetro y esta hoja.

**Antes de empezar:** instala el `.exe`, entra como admin, abre Diagnóstico (Ctrl+Shift+D), elige la POS80 y toca «Guardar impresora». «Leer estado» muestra lo que dice Windows; cópialo tal cual.
trabajos=0 trabajo=0x0 impresora=0x0 atributos=0x440 cola=0ms

## 1. Normal

Imprime cinco pedidos de ejemplo, uno tras otro.

| Pregunta | Anota |
|---|---|
| ¿Salieron los cinco, con dos cortes y el cajón una vez cada uno? | Si |
| Segundos que dice la app en cada uno | 8.2, 0.9, 0.9, 0.9, 0.9 |
| El más tardado, ¿pasó de 8 segundos o salió un aviso sin razón? |Si paso de 8, no salio un aviso |
| ¿Se leen bien los acentos, las comillas y «(no)» y «(emoji)» en la nota? | Todo bien |
| «Leer estado» con todo bien | Todo bien |

## 2. Estado sin imprimir

Provoca cada falla, espera hasta 90 segundos y toca «Leer estado». Luego arréglala.

| Falla | ¿Qué dice Inicio? | Segundos en cambiar | «Leer estado» | Segundos en volver a «Impresora lista» |
|---|---|---|---|---|
| Apagada | La impresora no respondió. (8.9 s) |  | trabajos=1 trabajo=0x0 impresora=0x0 atributos=0x440 cola=0ms | 4 |
| Sin el cable USB | Impresora desconectada · Apagada o desconectada | 9 | trabajos=1 trabajo=0x0 impresora=0x0 atributos=0x440 cola=0ms | 1.3 |
| Sin papel | Impresora lista | No cambio | trabajos=0 trabajo=0x0 impresora=0x0 atributos=0x40 cola=0ms | 1.5 |
| Tapa abierta | Impresora lista | No cambio | trabajos=0 trabajo=0x0 impresora=0x0 atributos=0x40 cola=0ms | 2 |

## 3. Imprimir con la falla y arreglarla sin cancelar

| Falla | ¿Avisó «La impresora no respondió»? ¿En cuántos segundos? | Al arreglarla, ¿salió una vez? | ¿Salió un ticket extra con caracteres raros? | ¿Abrió el cajón? | ¿Se quitó solo el aviso? |
|---|---|---|---|---|---|
| Apagada | Si, 8.7 | Si | No | Si | Si |
| Sin el cable USB | Si, 8.7 | Si | No | Si | Si |
| Sin papel | No | Si | Si | Si | Si |
| Tapa abierta | No | Si | Si | Si | Si |

Si sin papel **no** avisó, anótalo con detalle: quiere decir que el ticket cupo en la memoria de la impresora y Windows lo dio por entregado.

## 4. Imprimir con la falla, cancelar y después arreglarla

| Falla | ¿Qué dijo la app al cancelar? | ¿La cola de Windows quedó vacía o en «Eliminando»? | Al arreglarla, ¿salió algo, aunque sea un pedazo? | ¿Abrió el cajón? | El siguiente pedido, ¿salió limpio? |
|---|---|---|---|---|---|
| Apagada | Se canceló. No salió: Prueba 13 (ticket y cocina). | Vacia | Nada | No | Si |
| Sin el cable USB | Se canceló. No salió: Prueba 15 (ticket y cocina). | Eliminado y vacia despues | No | No | Si |
| Sin papel | No lo dejo cancelar | Seguia en cola | Si todo, mas el ticket extra con simbolos | Si | Si |
| Tapa abierta | No lo dejo cancelar | Seguia en cola | Si todo, mas el ticket extra con simbolos | Si | Si |

## 5. Casos especiales

| Prueba | Anota |
|---|---|
| Se acaba el papel a medio ticket. Pon papel sin cancelar: ¿qué sale? | |
| Igual, pero cancelando antes de poner papel: ¿qué sale? | |
| Apagada, imprime tres pedidos de ejemplo seguidos. ¿Dice uno atorado y dos en espera? | |
| Espera 15 segundos y préndela: ¿salen los tres en orden? ¿Cuántas veces abrió el cajón? (esperado: una) | |
| Con uno atorado, cierra la app y ábrela: ¿avisa «una impresión anterior»? ¿Se puede cancelar? | |
| Escribe en el campo de Diagnóstico mientras sale el aviso: ¿se perdió alguna letra? | |
| Deja la app abierta 5 minutos: ¿se ve algún parpadeo? ¿Se siente lenta la PC? | |

Muy especiales, pendientes. ¿Podemos seguir?

## 6. La v2 y el cajón

- [ Si ] Con la impresora apagada, reimprime un ticket de la v2 y uno de ejemplo. Cancela en la app nueva: el de la v2 sigue en la cola de Windows y sale al prenderla.
- [ Si ] Al terminar, la v2 imprime un ticket normal.
- [ Verifica ] Las carpetas de la v2 no cambiaron (ADR-009, pendiente de la A4).
- [ El patron ] ¿Hay llave del cajón y quién la tiene? 
- [ No ] ¿El cajón abre sin papel?

## 7. Al terminar

- [ Listo ] Vacía la cola de Windows.
- [ Listo ] Copia `%APPDATA%\KokosPOS\logs\main.log` a la USB: trae cada intento con su resultado, sus tiempos y lo que dijo Windows.
- [ Okay ] Con esto se ajustan los tiempos (8, 5 y 60 segundos) y se cierra el ADR-015.

## Resultado

Las conclusiones y los tiempos están en el ADR-015. Después de esta visita, la vigilancia pasó de 8 a 12 segundos e «Impresora lista» cambió a «Impresora conectada». Lo que falta de la sección 5 quedó en los pendientes de `docs/ESTADO.md`.
