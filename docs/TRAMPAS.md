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

Ya aplicadas aquí (A2):
- **`Error: Electron uninstall`.** Electron 44 ya no baja su binario al instalar y electron-vite 5 no lo encuentra. Qué hacer: `install-electron` va en el `postinstall` de la raíz y dentro de los scripts `dev` y `test:e2e`, no en un `predev`, porque npm omite los scripts pre y post con `ignore-scripts`.
- **Migración que se salta sin aviso.** drizzle compara el `when` del journal con la última migración aplicada. Qué hacer: no editar `_journal.json` a mano; `journal.test.ts` exige que crezca.
- **`PRAGMA foreign_keys` dentro de una transacción.** No cambia, y drizzle migra todo en una. Qué hacer: `openDatabase` apaga las llaves fuera de la transacción, compara las violaciones antes y después y restaura el respaldo si aumentan. No migrar por otro camino.
- **La e2e ve la pantalla vieja.** Las e2e corren la app de `apps/desktop/out/`. Qué hacer: usar `npm run test:e2e`, que construye antes; `npx playwright test` solo no reconstruye.
- **Playwright y la ventana caída.** Una orden pendiente sobre la ventana que se cae (también la traza) lanza «Target crashed», y un `executeJavaScript` sobre ella no responde nunca. Qué hacer: en `ventana-caida.spec.ts` no se usa `page` después de la caída, la traza va apagada y main espera `render-process-gone` y `did-finish-load`.
- **Instancia única y carpeta de datos.** El candado vive en `userData`. Qué hacer: `applyDataDir()` va antes de `requestSingleInstanceLock()`; si no, la app instalada y la de desarrollo (o dos e2e) pelean por el mismo candado.

## Del repo nuevo

- **Vitest 4.1 jala Vite 8.** Síntoma: npm instala Vite 8 aunque el monitor fije 7.3.8. Causa: Vitest resuelve vite desde la raíz. Qué hacer: vite 7.3.8 fijado también en el `package.json` raíz; no quitarlo al limpiar dependencias.
- **Borrar `caja.db` con la app abierta (Linux).** Síntoma: al reabrir, pide crear el admin otra vez y no queda nada de la sesión. Causa: en Linux, borrar un archivo abierto no lo cierra; la app sigue escribiendo en un archivo sin nombre que desaparece al cerrarla. En Windows no pasa, porque no deja borrarlo. Qué hacer: cerrar la app antes de borrar la base, y borrar también `caja.db-wal` y `caja.db-shm` (`rm -f caja.db*`).
- **En Windows, matar solo el proceso principal deja vivos a sus hijos.** Síntoma: tras `proc.kill('SIGKILL')`, la app relanzada sale con código 0 sin abrir ventana (en Playwright, `electron.launch: WebSocket error: read ECONNRESET`), y borrar la carpeta de datos da `EPERM`. Causa: en Windows, `kill` termina solo a main; la ventana, la GPU y los utilitarios siguen vivos, retienen el candado de instancia única y archivos de la carpeta de datos. Qué hacer: las e2e matan el árbol completo (`matarArbol` en `e2e/helpers.ts`: `taskkill /PID <pid> /T /F` en Windows, SIGKILL en Linux) y esperan a que no quede vivo ninguno de los procesos de `app.getAppMetrics()` antes de relanzar.
- **Copiar `caja.db` a otra PC.** Síntoma: dos cajas con el mismo `device_id` y la misma sucursal; en la nube sus folios y su bitácora se mezclarían. Causa: la identidad de la caja vive en `settings`, dentro de la base. Qué hacer: una caja nueva empieza con la base vacía. Copiar la base solo sirve para reemplazar a la PC anterior, que ya no se vuelve a usar.
- **Un `.ps1` dentro del `.asar` o con acentos.** Síntoma: funciona en desarrollo y falla instalado, o falla con errores de sintaxis raros. Causa: PowerShell no puede leer dentro de un `.asar`, y PowerShell 5.1 lee un archivo sin BOM con la página de códigos de Windows. Qué hacer: el script va por `extraResources` y en ASCII puro (lo exige `raw-print.test.ts`).
- **«Enviado» no es «impreso».** Síntoma: el log dice `resultado=ok` y no sale nada. En la C1, el método A dejó en el log «ok» con una hoja en blanco. Causa: winspool y `webContents.print` solo confirman que la cola de Windows aceptó el trabajo. Qué hacer: no decir «impreso». Desde la C2 se vigila el trabajo, pero `printed` solo significa que salió de la cola.
- **Impresora apagada.** Síntoma: la app dice «se envió» y no sale nada; al encenderla, el ticket sale solo, con todo y cajón. Causa: el trabajo se queda en la cola de Windows. Qué hacer: la caja avisa «La impresora no respondió» y «Cancelar impresión» lo borra de la cola (ADR-015).
- **Impresora sin papel.** Síntoma: la app dice «se envió»; al poner papel sale el ticket y, encima, otro extra con caracteres raros. Causa probable: el spooler reintenta y manda parte del trabajo dos veces. Qué hacer: lo mismo que con la impresora apagada (C2).
- **El pulso de cajón de la v2.** `node-thermal-printer` manda `1B 70 00 1B 70 01`: parecen dos pulsos, pero `ESC p` pide dos tiempos y la impresora toma el segundo comando como los tiempos del primero (27 y 112). Qué hacer: mandar el comando completo, `1B 70 00 1B 70`, una sola vez.
- **Cuota de artefactos de GitHub (2 GB, plan Pro).** Es de toda la cuenta, se mide acumulada en el mes y borrar artefactos no la libera hasta el siguiente ciclo. Con presupuesto $0, el upload falla. Hoy kokos-pos es público y no cuenta; si vuelve a privado, el instalador se sube solo con `workflow_dispatch`. Por eso los uploads llevan `retention-days: 7` y el de las trazas, `continue-on-error`.
- **Los números de trabajo de Windows se repiten.** Síntoma posible: cancelar «el trabajo 5» borra un ticket de la v2. Causa: la cola reutiliza los números y es de todos los programas. Qué hacer: buscar por el nombre del trabajo (`Koko's POS <uuid>`), nunca por número.
- **Un trabajo que termina bien puede verse «eliminando».** Windows lo marca así un momento al quitarlo de la lista. Qué hacer: solo cuenta como cancelado si nunca empezó a imprimirse (`Watch` en `raw-print.ps1`).
- **El C# dentro de un `.ps1` es C# 5.** PowerShell 5.1 usa el compilador de .NET Framework: `out var`, `$""` y `?.` no compilan y el script sale con código 3. En Fedora no se nota. Qué hacer: compilarlo con `LangVersion` 5 antes de subirlo; el CI de Windows lo corre de verdad.
- **Revisar el texto antes de acomodarlo.** Un emoji mide dos en `length` y su reemplazo mide más. Qué hacer: `toPrintable` va antes de partir renglones (`layout`), no al codificar.
