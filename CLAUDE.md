# Morasul Cream: app de gestión (reconstrucción)

Web privada de gestión para Morasul Cream (helados artesanales). Usuarios: ~6 personas, casi todas desde el celular. Dos sedes: **Principal** (producción) y **Gacha** (venta). Todo en **español**.

## Reglas que no se negocian
1. **La base de datos de Supabase NO se rompe.** Proyecto `kzoxyeoavxfosctyaigz`. Solo se AGREGA (tablas, columnas con default, funciones, valor `observer` al enum `app_role`). Nunca borrar ni renombrar tablas, columnas, triggers ni la vista `stock_calculated`. Ver `docs/03-base-de-datos.md`.
2. **El diseño ya está decidido.** Los archivos de `design/*.dc.html` son el diseño aprobado ("Heladería suave"). Se reconstruyen en React fiel a esos archivos (colores, tamaños, textos, flujos). No inventar otro estilo. Ver `docs/02-diseno.md`.
3. **Funciona con mala señal.** Las ventas y gastos se guardan primero en el celular y se envían solas. Ver `docs/04-offline.md`.
4. **Panel idéntico para todos los roles.** Solo cambian las alertas y la barra de abajo. Ver `docs/01-producto-y-roles.md`.
5. **Los permisos se aplican en la base (RLS), no solo ocultando botones.**
6. Los datos de los diseños son de ejemplo. Los datos reales ya están en Supabase.

## Stack
Vite + React + TypeScript, Tailwind, Supabase (auth + Postgres + RLS), TanStack Query con persistencia local, PWA (instalable en pantalla de inicio), despliegue en Vercel (dominio vercel.app, acceso privado con login).

## Cómo trabajar
- Trabaja por fases (`docs/05-fases.md`). Termina una, prueba, pregunta antes de seguir.
- Antes de tocar la base: lee el esquema real con el MCP de Supabase y aplica solo migraciones de `supabase/migrations/`.
- Dinero siempre en pesos enteros (COP), formato `$12.500`.
- Fechas en zona `America/Bogota`. Quincenas: 1–15 y 16–fin de mes.
- Mínimo 13 px de letra, botones táctiles de 44 px o más.
