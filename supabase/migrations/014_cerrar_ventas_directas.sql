-- Cierra la inserción y edición DIRECTA de ventas. Solo ELIMINA políticas y quita un permiso de ejecución; no toca tablas, columnas,
-- triggers ni vistas. Las ventas siguen por registrar_venta / registrar_fiado / corregir_venta / actualizar_orden (security definer,
-- con sede_permitida()). Para revertir: docs/08-revertir-ventas-directas.md
drop policy if exists so_insert on public.sales_orders;
drop policy if exists seller_insert_sales on public.sales_log;
drop policy if exists seller_update_sales on public.sales_log;
-- registrar_orden es una función antigua SIN revisión de sede: ya no se llama desde la app; registrar_venta (security definer) la sigue usando por dentro.
revoke execute on function public.registrar_orden(date, text, jsonb, numeric, numeric, numeric, text) from public, anon, authenticated;
