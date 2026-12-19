# C2 · Segunda visita a la caja: estado de la impresora y «Cancelar impresión»

Sirve para cerrar el ADR-015 y la C2. Hazla fuera del horario de venta: las pruebas abren el cajón y usan la impresora de la v2.

**Lleva:** el `.exe` del CI en una USB, un rollo de papel, un cronómetro y esta hoja.

**Antes de empezar:** instala el `.exe`, entra como admin, abre Diagnóstico (Ctrl+Shift+D), elige la POS80 y toca «Guardar impresora». «Leer estado» muestra lo que dice Windows; cópialo tal cual.

## 1. Normal

Imprime cinco pedidos de ejemplo, uno tras otro.

| Pregunta | Anota |
|---|---|
| ¿Salieron los cinco, con dos cortes y el cajón una vez cada uno? | |
| Segundos que dice la app en cada uno | |
| El más tardado, ¿pasó de 8 segundos o salió un aviso sin razón? | |
| ¿Se leen bien los acentos, las comillas y «(no)» y «(emoji)» en la nota? | |
| «Leer estado» con todo bien | |

## 2. Estado sin imprimir

Provoca cada falla, espera hasta 90 segundos y toca «Leer estado». Luego arréglala.

| Falla | ¿Qué dice Inicio? | Segundos en cambiar | «Leer estado» | Segundos en volver a «Impresora lista» |
|---|---|---|---|---|
| Apagada | | | | |
| Sin el cable USB | | | | |
| Sin papel | | | | |
| Tapa abierta | | | | |

## 3. Imprimir con la falla y arreglarla sin cancelar

| Falla | ¿Avisó «La impresora no respondió»? ¿En cuántos segundos? | Al arreglarla, ¿salió una vez? | ¿Salió un ticket extra con caracteres raros? | ¿Abrió el cajón? | ¿Se quitó solo el aviso? |
|---|---|---|---|---|---|
| Apagada | | | | | |
| Sin el cable USB | | | | | |
| Sin papel | | | | | |
| Tapa abierta | | | | | |

Si sin papel **no** avisó, anótalo con detalle: quiere decir que el ticket cupo en la memoria de la impresora y Windows lo dio por entregado.

## 4. Imprimir con la falla, cancelar y después arreglarla

| Falla | ¿Qué dijo la app al cancelar? | ¿La cola de Windows quedó vacía o en «Eliminando»? | Al arreglarla, ¿salió algo, aunque sea un pedazo? | ¿Abrió el cajón? | El siguiente pedido, ¿salió limpio? |
|---|---|---|---|---|---|
| Apagada | | | | | |
| Sin el cable USB | | | | | |
| Sin papel | | | | | |
| Tapa abierta | | | | | |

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

## 6. La v2 y el cajón

- [ ] Con la impresora apagada, reimprime un ticket de la v2 y uno de ejemplo. Cancela en la app nueva: el de la v2 sigue en la cola de Windows y sale al prenderla.
- [ ] Al terminar, la v2 imprime un ticket normal.
- [ ] Las carpetas de la v2 no cambiaron (ADR-009, pendiente de la A4).
- [ ] ¿Hay llave del cajón y quién la tiene? 
- [ ] ¿El cajón abre sin papel?

## 7. Al terminar

- [ ] Vacía la cola de Windows.
- [ ] Copia `%APPDATA%\KokosPOS\logs\main.log` a la USB: trae cada intento con su resultado, sus tiempos y lo que dijo Windows.
- [ ] Con esto se ajustan los tiempos (8, 5 y 60 segundos) y se cierra el ADR-015.
