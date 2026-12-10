# Estado del proyecto

> Este archivo se pega al inicio de cada sesión junto con `AGENTS.md`. Actualízalo en cada rama de tarea, antes de mezclarla a `develop`.

**Último commit en develop:** [A0: documentos iniciales]
**Versión en main:** ninguna todavía (la v2 sigue en producción).
**Tarea en curso:** A1 · Monorepo, herramientas y CI.
**Lanzamiento:** sin fecha; al terminar la etapa G.

## Hecho

- **A0 · Documentos iniciales y ramas:** `main` y `develop` creadas (`develop` por omisión en GitHub). `AGENTS.md`, `CLAUDE.md`, `docs/` (PLAN, ESTADO, DECISIONES, REGLAS-NEGOCIO, TRAMPAS) y `docs/legacy/esquema-v2.sql` (esquema de la v2, solo referencia).

## Siguiente

- A1 → A2 → A3 → A4 (ver `docs/PLAN.md`).
- En paralelo, cuando Ivan tenga los datos: C1 (prueba de impresión). Necesita el modelo de las impresoras de cliente y de cocina, cómo se conectan y la versión de Windows de la caja.

## Pendientes del negocio

Ver los **PENDIENTE** de `docs/REGLAS-NEGOCIO.md`. Los que bloquean pronto:
- Roles y permisos de quien toma órdenes (A3).
- Apertura de caja y efectivo contado en el corte (E3).
- Qué imprime cocina al editar una comanda (E2).

## Problemas conocidos

- **Producción (v2) sigue con sus problemas** hasta el lanzamiento (ADR-001): log que crece en la PC de la caja, API de Render sin autenticación, contraseña de la base en el historial del repo viejo y Supabase sin RLS. No se toca; se resuelve al apagar Render y pausar el Supabase viejo (G3).
