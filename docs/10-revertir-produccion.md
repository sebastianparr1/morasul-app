# Revertir: cierre de escritura directa en production_log y lote_despachos (migración 017)

Se eliminaron 3 políticas. Desde ahora la producción solo se registra con `crear_tanda` / `crear_lote` y se edita con `actualizar_lote` / `eliminar_lote`
(security definer, con revisión de rol). `lote_despachos` ya no admite inserciones desde el navegador (no se usaba: 0 filas).
Quedan sin cambios: `admin_delete_production`, `auth_read_production`, `admin_delete_lote_despachos`, `auth_read_lote_despachos`.

## SQL exacto para recrear lo anterior
```sql
create policy prod_insert_production on public.production_log as permissive for insert to authenticated
  with check (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role));

create policy prod_update_production on public.production_log as permissive for update to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role));

create policy roles_insert_lote_despachos on public.lote_despachos as permissive for insert to authenticated
  with check ((created_by = auth.uid()) and (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'seller'::app_role) or has_role(auth.uid(), 'production'::app_role)));
```
