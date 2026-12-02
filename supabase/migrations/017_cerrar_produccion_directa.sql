-- Cierra la escritura DIRECTA en production_log y lote_despachos. Solo ELIMINA políticas; no toca tablas, columnas, triggers ni vistas.
-- production_log: la producción se registra solo con crear_tanda / crear_lote y se edita con actualizar_lote / eliminar_lote (todas security definer,
-- con revisión de rol); el trigger sync_stock_from_movement (security definer) suma el stock. La app solo LEE production_log.
-- lote_despachos: ninguna función ni pantalla escribe ahí y no tiene filas; el trigger validate_lote_despacho se queda por si se usa más adelante.
-- Para revertir: docs/10-revertir-produccion.md
drop policy if exists prod_insert_production on public.production_log;
drop policy if exists prod_update_production on public.production_log;
drop policy if exists roles_insert_lote_despachos on public.lote_despachos;
