-- Fase 8 (Historial, solo admin). Solo AGREGA dos funciones; no toca tablas, triggers ni stock_calculated.
-- La pestaña "Correcciones" reutiliza reporte_periodo (auditoría de 010).

-- 1) Movimientos del negocio (ventas, producción, envíos, ajustes) de un rango de fechas, del más nuevo al más viejo.
create or replace function historial_movimientos(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_ini timestamptz; v_fin timestamptz; v_res jsonb;
begin
  if auth.uid() is null or not has_role(auth.uid(), 'admin') then raise exception 'Solo el admin puede ver el historial'; end if;
  if p_hasta < p_desde or p_hasta - p_desde > 366 then raise exception 'Rango de fechas inválido'; end if;
  v_ini := p_desde::timestamp at time zone 'America/Bogota';
  v_fin := (p_hasta + 1)::timestamp at time zone 'America/Bogota';

  select coalesce(jsonb_agg(m order by (m->>'cuando') desc), '[]'::jsonb) into v_res from (
    select * from (
      -- Ventas
      select jsonb_build_object('tipo','venta','id',o.id,'cuando',o.created_at,'sede',o.sede,'titulo','Venta',
        'detalle', coalesce(nullif(concat_ws(' + ',
            case when o.amount_cash  > 0 then 'Efectivo' end,
            case when o.amount_nequi > 0 then 'Nequi' end,
            case when o.amount_llave > 0 then 'Llave' end), ''), 'Fiado'),
        'valor', o.total, 'unidad','$', 'por', o.created_by,
        'corregido', exists (select 1 from venta_correcciones vc where vc.order_id = o.id)) as m
      from sales_orders o where o.created_at >= v_ini and o.created_at < v_fin
      union all
      -- Producción
      select jsonb_build_object('tipo','prod','id',pl.id,'cuando',pl.created_at,'sede','principal','flavor_id',pl.flavor_id,'titulo','',
        'detalle', coalesce('Lote ' || (select l.codigo from lotes l where l.production_log_id = pl.id limit 1), 'Producción'),
        'valor', pl.quantity, 'unidad','u', 'por', pl.created_by, 'corregido', false)
      from production_log pl join flavors f on f.id = pl.flavor_id where pl.created_at >= v_ini and pl.created_at < v_fin
      union all
      -- Envíos de Principal a Gacha
      select jsonb_build_object('tipo','envio','id',r.id,'cuando',r.created_at,'sede','principal','titulo','Envío a Gacha',
        'detalle', case r.status when 'pendiente' then 'Por confirmar en Gacha' when 'confirmada' then 'Confirmado en Gacha' when 'editada' then 'Confirmado con diferencia' when 'devuelta' then 'Devuelto a Principal' else coalesce(r.status,'') end
                   || ' · ' || (select count(*) from reception_items ri where ri.reception_id = r.id) || ' sabores',
        'valor', (select coalesce(sum(ri.quantity_sent),0) from reception_items ri where ri.reception_id = r.id), 'unidad','u',
        'por', r.created_by, 'corregido', exists (select 1 from auditoria_envios_acciones a where a.reception_id = r.id))
      from receptions r where r.created_at >= v_ini and r.created_at < v_fin
      union all
      -- Ajustes de inventario (incluye conteos y conteo inicial)
      select jsonb_build_object('tipo','ajuste','id',ia.id,'cuando',ia.created_at,'sede',ia.sede,'flavor_id',ia.flavor_id,'antes',ia.old_value,'despues',ia.new_value,
        'titulo','',
        'detalle', 'Motivo: ' || coalesce(ia.reason,'—'), 'valor', ia.new_value, 'unidad','u', 'por', ia.adjusted_by, 'corregido', false)
      from inventory_adjustments ia join flavors f on f.id = ia.flavor_id where ia.created_at >= v_ini and ia.created_at < v_fin
    ) x order by (m->>'cuando') desc limit 500
  ) y;

  return jsonb_build_object('movimientos', v_res,
    'usuarios', (select coalesce(jsonb_object_agg(p.user_id, coalesce(nullif(p.full_name,''), p.username)), '{}'::jsonb) from profiles p));
end $$;
revoke all on function historial_movimientos(date, date) from public, anon;
grant execute on function historial_movimientos(date, date) to authenticated;

-- 2) Ajustar el stock de un sabor (solo admin, con conexión). Guarda quién, cuándo, antes, después y motivo en inventory_adjustments;
--    el trigger existente recalcula el stock. "Antes" = lo que dice el sistema (stock_disponible), igual que el conteo.
create or replace function ajustar_stock(p_sede text, p_flavor_id uuid, p_nuevo int, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_old int; v_f flavors;
begin
  if auth.uid() is null or not has_role(auth.uid(), 'admin') then raise exception 'Solo el admin puede ajustar el stock'; end if;
  if p_sede not in ('principal','gacha') then raise exception 'Sede inválida'; end if;
  if p_nuevo is null or p_nuevo < 0 then raise exception 'La cantidad no puede ser negativa'; end if;
  if nullif(trim(coalesce(p_motivo,'')), '') is null then raise exception 'El motivo es obligatorio'; end if;
  select * into v_f from flavors where id = p_flavor_id;
  if v_f.id is null or not coalesce(v_f.active, false) then raise exception 'Ese sabor no se puede ajustar'; end if;
  select coalesce(quantity_disponible, 0) into v_old from stock_disponible where flavor_id = p_flavor_id and sede = p_sede;
  v_old := coalesce(v_old, 0);
  if v_old = p_nuevo then raise exception 'La cantidad es igual a la que dice el sistema'; end if;
  insert into inventory_adjustments (flavor_id, sede, old_value, new_value, reason, adjusted_by)
  values (p_flavor_id, p_sede, v_old, p_nuevo, left(trim(p_motivo), 300), auth.uid());
  return jsonb_build_object('antes', v_old, 'despues', p_nuevo);
end $$;
revoke all on function ajustar_stock(text, uuid, int, text) from public, anon;
grant execute on function ajustar_stock(text, uuid, int, text) to authenticated;
