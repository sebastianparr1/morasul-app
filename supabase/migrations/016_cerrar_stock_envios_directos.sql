-- Cierra la escritura DIRECTA en stock, receptions y reception_items. Solo ELIMINA políticas; no toca tablas, columnas, triggers ni vistas.
-- Quienes escriben de verdad son funciones security definer (_crear_recepcion/crear_envio/despachar_pedido, confirmar_envio,
-- confirmar_envio_por_gacha, devolver_envio, corregir_venta, anular_venta, ajustar_stock) y el trigger sync_stock_from_movement.
-- La app no escribe directo en estas tablas. Para revertir: docs/09-revertir-stock-envios.md
drop policy if exists prod_upsert_stock on public.stock;
drop policy if exists prod_update_stock on public.stock;
drop policy if exists admin_prod_insert_receptions on public.receptions;
drop policy if exists seller_update_receptions on public.receptions;
drop policy if exists admin_prod_insert_reception_items on public.reception_items;
drop policy if exists seller_update_reception_items on public.reception_items;
