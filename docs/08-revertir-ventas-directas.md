# Revertir: cierre de inserción y edición directa de ventas (migración 014)

Se eliminaron tres políticas de las tablas de ventas y se quitó el permiso de ejecutar `registrar_orden` a los usuarios.
Desde ahora las ventas solo se crean y corrigen con `registrar_venta`, `registrar_fiado`, `corregir_venta` y `actualizar_orden`
(todas `security definer`, revisan la sede con `sede_permitida()` y escriben con permisos del dueño de la tabla).

## SQL exacto para recrear lo anterior
```sql
create policy so_insert on public.sales_orders as permissive for insert to authenticated
  with check ((auth.uid() = created_by) and (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'seller'::app_role) or has_role(auth.uid(), 'production'::app_role)));

create policy seller_insert_sales on public.sales_log as permissive for insert to authenticated
  with check ((auth.uid() = created_by) and (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'seller'::app_role) or has_role(auth.uid(), 'production'::app_role)));

create policy seller_update_sales on public.sales_log as permissive for update to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or ((created_by = auth.uid()) and (has_role(auth.uid(), 'seller'::app_role) or has_role(auth.uid(), 'production'::app_role))));

-- permisos de registrar_orden como estaban (PUBLIC, anon, authenticated)
grant execute on function public.registrar_orden(date, text, jsonb, numeric, numeric, numeric, text) to public, anon, authenticated;
```
