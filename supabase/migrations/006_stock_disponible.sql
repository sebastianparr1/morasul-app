-- Morasul Cream: migración 006 (ajuste de la Fase 5). SOLO AGREGA una vista y reemplaza una función propia (_crear_recepcion).
-- No toca triggers, stock_calculated, receptions ni reception_items.
--
-- Regla de stock de un envío (Principal → Gacha):
--  * Al enviar, los helados salen físicamente de Principal: Principal baja de inmediato. Gacha solo los ve al confirmar.
--    Mientras tanto se muestran "En camino".
--  * Al confirmar: si llegan menos, lo que sobró vuelve a Principal; si llegan más, el extra se descuenta de Principal.
--  stock_calculated sigue como está (resta de Principal lo ENVIADO al confirmar y suma a Gacha lo RECIBIDO); esta vista
--  añade lo que falta para cumplir la regla:
--    Principal disponible = stock_calculated
--                           − enviado en envíos pendientes            (ya salió, aunque Gacha no lo confirme)
--                           + (enviado − recibido) de los confirmados  (sobrante vuelve; extra se descuenta)
--    Gacha disponible     = stock_calculated;  en_camino = enviado en envíos pendientes
--  Igual que stock_calculated, solo cuenta envíos creados después del último ajuste de inventario/conteo del sabor
--  (el conteo ya refleja lo que físicamente quedó en Principal).
--  La corrección "sobrante vuelve / extra se descuenta" solo aplica a envíos creados desde configuracion.stock_disponible_desde
--  (fecha de arranque de esta regla). Los envíos anteriores con diferencia ya pasaron por conteos y ajustes: contarlos
--  cambiaría el stock real de hoy. Para aplicarla también al historial, el admin pone esa clave en una fecha anterior.

insert into configuracion (clave, valor, descripcion) values
  ('stock_disponible_desde', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
   'Desde cuándo un envío con diferencia devuelve el sobrante a Principal (o descuenta el extra)')
on conflict (clave) do nothing;

create or replace view stock_disponible with (security_invoker = true) as
with corte as (
  select coalesce((select valor::timestamptz from configuracion where clave = 'stock_disponible_desde'), now()) as desde
),
ultimo_ajuste as (
  select distinct on (flavor_id, sede) flavor_id, sede, created_at as ajuste_fecha
  from inventory_adjustments order by flavor_id, sede, created_at desc
),
en_camino as (
  select ri.flavor_id, sum(ri.quantity_sent)::bigint as q
  from reception_items ri join receptions r on r.id = ri.reception_id
  where r.status = 'pendiente' group by 1
),
salen_de_principal as (
  select ri.flavor_id, sum(ri.quantity_sent)::bigint as q
  from reception_items ri join receptions r on r.id = ri.reception_id
  left join ultimo_ajuste a on a.flavor_id = ri.flavor_id and a.sede = 'principal'
  where r.status = 'pendiente' and (a.ajuste_fecha is null or r.created_at > a.ajuste_fecha) group by 1
),
ajuste_confirmados as (
  select ri.flavor_id, sum(ri.quantity_sent - coalesce(ri.quantity_received, ri.quantity_sent))::bigint as q
  from reception_items ri join receptions r on r.id = ri.reception_id
  cross join corte c
  left join ultimo_ajuste a on a.flavor_id = ri.flavor_id and a.sede = 'principal'
  where r.status in ('confirmada','editada') and r.created_at >= c.desde
    and (a.ajuste_fecha is null or r.created_at > a.ajuste_fecha) group by 1
)
select sc.flavor_id, sc.flavor_name, sc.sede, sc.quantity_calculated,
       (case when sc.sede = 'principal'
             then sc.quantity_calculated - coalesce(sp.q, 0) + coalesce(ac.q, 0)
             else sc.quantity_calculated end)::bigint as quantity_disponible,
       (case when sc.sede = 'gacha' then coalesce(ec.q, 0) else 0 end)::bigint as en_camino
from stock_calculated sc
left join en_camino ec on ec.flavor_id = sc.flavor_id
left join salen_de_principal sp on sp.flavor_id = sc.flavor_id
left join ajuste_confirmados ac on ac.flavor_id = sc.flavor_id;

revoke all on stock_disponible from anon;
grant select on stock_disponible to authenticated;

-- El candado de envíos ahora usa la vista (ya descuenta lo que va en camino)
create or replace function _crear_recepcion(p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare agg record; f flavors; v_disp int; v_id uuid; v_hoy date := (now() at time zone 'America/Bogota')::date;
begin
  if jsonb_array_length(coalesce(p_items,'[]'::jsonb)) = 0 then raise exception 'El envío no tiene sabores'; end if;
  perform pg_advisory_xact_lock(hashtext('stock-envios'));
  for agg in select (x->>'flavor_id')::uuid as fid, sum((x->>'quantity')::int)::int as q
             from jsonb_array_elements(p_items) x group by 1 loop
    if agg.q <= 0 then raise exception 'Cantidad inválida'; end if;
    select * into f from flavors where id = agg.fid;
    if f.id is null then raise exception 'Sabor no encontrado'; end if;
    if not coalesce(f.active, false) then raise exception 'El sabor % ya no se envía', trim(f.name); end if;
    select coalesce((select sd.quantity_disponible from stock_disponible sd where sd.flavor_id = agg.fid and sd.sede = 'principal'), 0) into v_disp;
    if agg.q > v_disp then
      raise exception 'No hay stock suficiente de %: hay %, quieres enviar %', trim(f.name), greatest(v_disp, 0), agg.q;
    end if;
  end loop;
  insert into receptions (date, status, created_by) values (v_hoy, 'pendiente', auth.uid()) returning id into v_id;
  insert into reception_items (reception_id, flavor_id, quantity, quantity_sent)
    select v_id, (x->>'flavor_id')::uuid, sum((x->>'quantity')::int)::int, sum((x->>'quantity')::int)::int
    from jsonb_array_elements(p_items) x group by 2;
  return v_id;
end $$;
revoke all on function _crear_recepcion(jsonb) from public, anon, authenticated;
