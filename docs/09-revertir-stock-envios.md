# Revertir: cierre de escritura directa en stock y envíos (migración 016)

Se eliminaron 6 políticas. Desde ahora `stock`, `receptions` y `reception_items` solo se modifican con funciones `security definer`
(crear/despachar/confirmar/devolver envíos, correcciones de venta, ajuste de stock) y con el trigger `sync_stock_from_movement`.

## SQL exacto para recrear lo anterior
```sql
create policy prod_upsert_stock on public.stock as permissive for insert to authenticated
  with check (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role));
create policy prod_update_stock on public.stock as permissive for update to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role) or has_role(auth.uid(), 'seller'::app_role));

create policy admin_prod_insert_receptions on public.receptions as permissive for insert to authenticated
  with check (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role));
create policy seller_update_receptions on public.receptions as permissive for update to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'seller'::app_role));

create policy admin_prod_insert_reception_items on public.reception_items as permissive for insert to authenticated
  with check (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role));
create policy seller_update_reception_items on public.reception_items as permissive for update to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'seller'::app_role));
```
