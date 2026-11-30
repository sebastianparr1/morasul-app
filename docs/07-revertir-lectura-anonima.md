# Revertir: lectura anónima cerrada (29 nov 2026)

Se eliminaron las 7 políticas `anon_read_*` (lectura sin sesión con la clave pública). Migración: `supabase/migrations/012_cerrar_lectura_anonima.sql`.
No se tocó `get_email_by_username` ni el inicio de sesión. Los usuarios con sesión no cambian (siguen con `auth_read_*`).

## SQL exacto para recrearlas (estado anterior)
```sql
create policy anon_read_agent_config on public.agent_config as permissive for select to anon using (true);
create policy anon_read_flavors on public.flavors as permissive for select to anon using (true);
create policy anon_read_production_log on public.production_log as permissive for select to anon using (true);
create policy anon_read_reception_items on public.reception_items as permissive for select to anon using (true);
create policy anon_read_receptions on public.receptions as permissive for select to anon using (true);
create policy anon_read_sales_log on public.sales_log as permissive for select to anon using (true);
create policy anon_read_stock on public.stock as permissive for select to anon using (true);
```

## Si algo externo (p. ej. un agente) dejó de leer
Ese acceso usaba la clave pública sin sesión. Lo correcto es darle un usuario con sesión (rol Observador) en vez de recrear estas políticas; si aun así hay que revertir, ejecuta el SQL de arriba.
