-- Cierra la lectura SIN SESIÓN (rol anon) de 7 tablas. Solo ELIMINA políticas anon_read_*; no toca tablas, vistas, triggers ni
-- get_email_by_username (inicio de sesión). Para revertir: docs/07-revertir-lectura-anonima.md
drop policy if exists anon_read_agent_config on public.agent_config;
drop policy if exists anon_read_flavors on public.flavors;
drop policy if exists anon_read_production_log on public.production_log;
drop policy if exists anon_read_reception_items on public.reception_items;
drop policy if exists anon_read_receptions on public.receptions;
drop policy if exists anon_read_sales_log on public.sales_log;
drop policy if exists anon_read_stock on public.stock;
