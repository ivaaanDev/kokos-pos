# Trampas

Errores que ya costaron tiempo, para no repetirlos. Cada una dice el síntoma, la causa y qué hacer.

## Heredadas de la v2

- **Log de 50 GB.** Síntoma: el disco de la caja se llena. Causa: logs en append sin tope; la salida del backend se escribía dos veces (archivo propio y pipe a `electron.log`); y, probablemente, un bucle EPIPE: el hijo huérfano escribe a un pipe roto, eso lanza `uncaughtException`, el manejador escribe otra vez y vuelve a fallar. Qué hacer: electron-log con `maxSize`, sin procesos hijo con pipe y sin un `uncaughtException` que vuelva a escribir en stdout.
- **Precios dentro del texto.** Los extras se guardaban como `"Peperoni (+$15)"` y la impresora los recuperaba con una regex. Cualquier edición rompía la cuenta. Qué hacer: renglones estructurados (ADR-005).
- **Envío repartido en los artículos.** `precio_unitario` incluía una fracción del envío (VIAJE / n artículos), con `numeric(10,2)` y redondeo. Editar una comanda le volvía a sumar el envío. Qué hacer: envío como renglón propio.
- **Horas sin zona.** `creado_en` es `timestamp without time zone` y se insertaba la hora de México como texto, mientras el servidor (Render, en UTC) imprimía con su propia hora. Qué hacer: guardar ISO UTC y derivar la fecha de negocio en `America/Mexico_City`.
- **Folio con `COUNT + 1`.** Dos ventas al mismo tiempo calculan el mismo folio. Qué hacer: asignarlo dentro de la transacción.
- **Enlaces por nombre.** Productos y modificadores apuntan a la categoría por su nombre: renombrar una categoría los desconecta. Qué hacer: llaves por id.
- **Especialidades detectadas por texto.** Una parte del código compara `grupo === "Especialidades"` y otra usa `includes("especialidad")`. Qué hacer: bandera en el grupo.
- **Supabase sin RLS.** La v2 tiene `GRANT ALL` a `anon` en todas las tablas y ninguna política. Qué hacer: RLS desde la F1 y pruebas pgTAP.
- **Módulos nativos en Windows.** node-gyp, VS Build Tools y binarios que no coinciden con el ABI de Electron («Module did not self-register»). Qué hacer: nada nativo nuevo (ADR-003, ADR-006).
- **`.env` en UTF-16.** Algunos editores de Windows guardan el `.env` en UTF-16 y dotenv no lo lee. Qué hacer: UTF-8 sin BOM; el CI no depende de `.env`.

## De Mostrador

Antes de copiar un módulo, lee la sección de `docs/TRAMPAS.md` de Mostrador que le corresponde. Ahí están las de e2e en Windows, triggers fuera del snapshot de Drizzle, `safeStorage` en Fedora y `signOut` global de supabase-js.

## Del repo nuevo

- **Vitest 4.1 jala Vite 8.** Síntoma: npm instala Vite 8 aunque el monitor fije 7.3.8. Causa: Vitest resuelve vite desde la raíz. Qué hacer: vite 7.3.8 fijado también en el `package.json` raíz; no quitarlo al limpiar dependencias.
