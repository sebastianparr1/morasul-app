-- Paso 1 de 2 para limitar las lecturas amplias. Solo AGREGA; no cierra nada todavía (eso es la 021, que se aplica DESPUÉS de publicar la app nueva).
--
--  * stock_calculado_def: copia INTERNA del cálculo de stock_calculated (que NO se toca). Nadie la puede consultar desde la API.
--  * stock_disponible pasa a leer de esa copia y a calcular con permisos del dueño. Así el stock que ve cada rol no depende de que pueda
--    leer ventas, ajustes o envíos (al cerrar esas lecturas en la 021, el stock sigue idéntico para todos). Solo muestra stock por sabor y sede.
--  * ventas_panel(desde): unidades vendidas por sabor, sede y día, SIN precios, pagos ni quién vendió. El Panel (igual para todos los roles) la usa
--    en lugar de leer sales_log línea por línea.
-- Para revertir: docs/13-revertir-lecturas.md
do $$
declare d_calc text; d_disp text;
begin
  d_calc := pg_get_viewdef('public.stock_calculated'::regclass, true);
  execute 'create or replace view public.stock_calculado_def as ' || d_calc;
  execute 'revoke all on public.stock_calculado_def from public, anon, authenticated';
  d_disp := pg_get_viewdef('public.stock_disponible'::regclass, true);
  if position('FROM stock_calculated sc' in d_disp) > 0 then
    execute 'create or replace view public.stock_disponible as ' || replace(d_disp, 'FROM stock_calculated sc', 'FROM stock_calculado_def sc');
  elsif position('FROM stock_calculado_def sc' in d_disp) = 0 then
    raise exception 'stock_disponible tiene otra forma: revisar antes de continuar';
  end if;
  execute 'alter view public.stock_disponible set (security_invoker = false)';
end $$;

create or replace function public.ventas_panel(p_desde date) returns table (flavor_id uuid, sede text, fecha date, unidades bigint)
language sql stable security definer set search_path = public as $$
  select s.flavor_id, s.sede, s."date", sum(s.quantity)::bigint
  from sales_log s
  where s."date" >= p_desde and exists (select 1 from user_roles ur where ur.user_id = auth.uid())
  group by s.flavor_id, s.sede, s."date"
$$;
revoke all on function public.ventas_panel(date) from public, anon;
grant execute on function public.ventas_panel(date) to authenticated;
