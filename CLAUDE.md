# Koko's POS

@AGENTS.md
@docs/ESTADO.md

`docs/PLAN.md` no se importa, para no cargarlo en cada sesión. Cuando una tarea lo pida («ejecuta la A2»), lee solo la fila de esa tarea.

## Comandos

Se llenan en la A1 y la A2. Mientras tanto, los de Mostrador son la referencia.

| Comando | Qué hace |
|---|---|
| `npm install` | Instala dependencias. Requiere Node 24 y npm 11 |
| `npm run dev` | Abre la caja en desarrollo |
| `npm run dev:monitor` | Abre el monitor en desarrollo |
| `npm run check` | Lint, tipos y pruebas unitarias |
| `npx playwright test --reporter=line` | Pruebas de punta a punta, con salida corta. En Fedora sin pantalla, antepón `xvfb-run -a` |
| `npm run dist:win` | Instalador de Windows. Solo en CI (`windows-latest`) |

## Forma de trabajar

### Ramas (git flow, ADR-010)

| Rama | Sale de | Se mezcla a | Para qué |
|---|---|---|---|
| `main` | — | — | Lo que se instala en la pizzería. Cada versión lleva tag `vX.Y.Z` |
| `develop` | `main` | `main` | Integración. Aquí llega cada tarea terminada |
| `feat/<id>-<nombre>` | `develop` | `develop` | Una tarea del plan (por ejemplo `feat/a2-caja-base`) |
| `fix/<nombre>` | `develop` | `develop` | Arreglo de algo que aún no está en `main` |
| `hotfix/<nombre>` | `main` | `main` y `develop` | Arreglo urgente de una versión instalada |

Nunca se mezcla una rama de tarea directo a `main`. `develop` pasa a `main` solo cuando Ivan decide sacar versión.

### El ciclo de cada tarea

1. Ivan abre la sesión con el prompt de la tarea (trae el modelo y el esfuerzo).
2. **Modo plan:** entregas el plan de `AGENTS.md` y esperas el OK. Ivan puede regresarlo con correcciones.
3. Creas la rama de la tarea desde `develop` actualizado y programas ahí.
4. Antes de decir que terminaste, corre `npm run check` y las e2e. Pega solo el resumen y las fallas.
5. Entregas el resumen de `AGENTS.md`, haces un commit convencional y actualizas la sección de la tarea en `docs/ESTADO.md`.
6. Ivan prueba a mano. **No hagas `git push` ni mezcles a `develop` o `main` sin su OK.**
7. Después de mezclar a `develop` se revisa el CI de `develop`, no solo el de la rama.

Lee solo los archivos que la tarea necesita; no explores el repo completo. Para copiar de Mostrador, abre solo los archivos que el plan nombra.

## Compact instructions

Al compactar, conserva: la tarea en curso, los archivos cambiados, las decisiones tomadas y las pruebas que fallan. Descarta las salidas completas de comandos.
