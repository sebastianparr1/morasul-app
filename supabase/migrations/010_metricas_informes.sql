-- Morasul Cream: migración 010 (Fase 8: métricas e informes). SOLO AGREGA funciones, un bucket privado, políticas y el cron.
-- Una sola función calcula todo (_reporte_periodo): la usan la pantalla de Métricas (vía reporte_periodo, solo admin) y el informe
-- quincenal (Edge Function con la llave de servicio). Así las dos siempre dicen lo mismo.
--
-- Reglas (docs/01 y 03):
--  * Unidades: en el día de la VENTA (sales_log.date). Incluye sabores inactivos (Mora mini) y las ventas anteriores al modelo de órdenes.
--  * Dinero: ventas = sales_orders.amount_* por su fecha; el dinero de una deuda fiada cuenta el día en que se PAGA (deudas.pagada_en).
--    Las ventas fiadas tienen pagos en 0, así que no suman hasta que paguen. Las líneas anteriores al 11 oct 2026 no tienen orden
--    ni medio de pago: cuentan en el dinero total como "sin_desglose".
--  * Efectivo para recoger = efectivo vendido + deudas cobradas en efectivo − gastos pagados en efectivo (misma fórmula de recaudo_calculo).
--    La base de caja NO se resta.
--  * Gastos: desde la nueva etapa (conteo inicial). Antes no hay registro: el informe lo dice en vez de mostrar $0.

-- ============ Cálculo del período ============
create or replace function _reporte_periodo(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_ini timestamptz := (p_desde::timestamp at time zone 'America/Bogota');
  v_fin timestamptz := ((p_hasta + 1)::timestamp at time zone 'America/Bogota');
  v_etapa date; v_gdesde date; v_ef jsonb := '{}'::jsonb; s text;
  v_ventas numeric; v_vdig numeric; v_deu numeric; v_ddig numeric; v_gas numeric;
begin
  if p_desde is null or p_hasta is null or p_hasta < p_desde then raise exception 'Fechas inválidas'; end if;
  if p_hasta - p_desde > 400 then raise exception 'El período es demasiado largo'; end if;

  -- Desde cuándo hay registro de gastos: la nueva etapa (conteo inicial) o el primer gasto registrado
  select min((valor::timestamptz at time zone 'America/Bogota')::date) into v_etapa
    from configuracion where clave in ('etapa_inicio_principal', 'etapa_inicio_gacha');
  v_gdesde := least(v_etapa, (select min(g.fecha) from gastos g where not g.anulado));

  foreach s in array array['principal', 'gacha'] loop
    select coalesce(sum(o.amount_cash), 0), coalesce(sum(o.amount_nequi + o.amount_llave), 0) into v_ventas, v_vdig
      from sales_orders o where o.sede = s and o.date between p_desde and p_hasta;
    select coalesce(sum(d.monto) filter (where d.pagada_metodo = 'efectivo'), 0), coalesce(sum(d.monto) filter (where d.pagada_metodo in ('nequi', 'llave')), 0) into v_deu, v_ddig
      from deudas d where d.sede = s and d.estado = 'pagada' and d.pagada_en >= v_ini and d.pagada_en < v_fin;
    select coalesce(sum(g.monto), 0) into v_gas
      from gastos g where g.sede = s and g.origen = 'efectivo' and not g.anulado and g.fecha between p_desde and p_hasta;
    v_ef := v_ef || jsonb_build_object(s, jsonb_build_object(
      'ventas_efectivo', v_ventas, 'deudas_efectivo', v_deu, 'gastos_efectivo', v_gas,
      'esperado', v_ventas + v_deu - v_gas, 'digital', v_vdig + v_ddig));
  end loop;

  return jsonb_build_object(
    'periodo', jsonb_build_object('desde', p_desde, 'hasta', p_hasta),
    'primera_orden', (select min(o.date) from sales_orders o),
    'gastos_registro', jsonb_build_object('desde', v_gdesde,
        'sin_registro', v_gdesde is null or p_hasta < v_gdesde,
        'parcial', v_gdesde is not null and v_gdesde > p_desde and v_gdesde <= p_hasta),
    'efectivo', v_ef,

    -- Por día y sede: unidades (día de la venta), ventas (órdenes) y dinero (con el cobro de deudas el día que se paga)
    'dias', (select coalesce(jsonb_agg(jsonb_build_object(
        'fecha', k.fecha, 'sede', k.sede, 'unidades', coalesce(u.unidades, 0), 'ordenes', coalesce(o.ordenes, 0), 'ventas_total', coalesce(o.total, 0),
        'efectivo', coalesce(o.efe, 0) + coalesce(dd.efe, 0), 'nequi', coalesce(o.neq, 0) + coalesce(dd.neq, 0), 'llave', coalesce(o.llv, 0) + coalesce(dd.llv, 0),
        'sin_desglose', coalesce(l.sin, 0)) order by k.fecha, k.sede), '[]'::jsonb)
      from (
        select sl.date as fecha, sl.sede from sales_log sl where sl.date between p_desde and p_hasta
        union select so.date, so.sede from sales_orders so where so.date between p_desde and p_hasta
        union select (dx.pagada_en at time zone 'America/Bogota')::date, dx.sede from deudas dx where dx.estado = 'pagada' and dx.pagada_en >= v_ini and dx.pagada_en < v_fin
      ) k
      left join (select sl.date as fecha, sl.sede, sum(sl.quantity)::int as unidades from sales_log sl where sl.date between p_desde and p_hasta group by 1, 2) u on u.fecha = k.fecha and u.sede = k.sede
      left join (select so.date as fecha, so.sede, count(*)::int as ordenes, sum(so.total) as total, sum(so.amount_cash) as efe, sum(so.amount_nequi) as neq, sum(so.amount_llave) as llv
                 from sales_orders so where so.date between p_desde and p_hasta group by 1, 2) o on o.fecha = k.fecha and o.sede = k.sede
      left join (select (dx.pagada_en at time zone 'America/Bogota')::date as fecha, dx.sede,
                        sum(dx.monto) filter (where dx.pagada_metodo = 'efectivo') as efe, sum(dx.monto) filter (where dx.pagada_metodo = 'nequi') as neq, sum(dx.monto) filter (where dx.pagada_metodo = 'llave') as llv
                 from deudas dx where dx.estado = 'pagada' and dx.pagada_en >= v_ini and dx.pagada_en < v_fin group by 1, 2) dd on dd.fecha = k.fecha and dd.sede = k.sede
      left join (select sl.date as fecha, sl.sede, sum(sl.quantity * sl.unit_price) as sin from sales_log sl where sl.order_id is null and sl.date between p_desde and p_hasta group by 1, 2) l on l.fecha = k.fecha and l.sede = k.sede
    ),

    -- Por sabor y sede (incluye sabores inactivos): unidades el día de la venta; dinero el día del cobro (las deudas, el día que se pagan)
    'sabores', (select coalesce(jsonb_agg(jsonb_build_object('flavor_id', z.flavor_id, 'sede', z.sede, 'unidades', z.unidades, 'dinero', z.dinero) order by z.unidades desc), '[]'::jsonb)
      from (
        select m.flavor_id, m.sede, sum(m.unidades)::int as unidades, sum(m.dinero) as dinero from (
          select sl.flavor_id, sl.sede, sl.quantity as unidades, case when so.payment_type is distinct from 'fiado' then sl.quantity * sl.unit_price else 0 end as dinero
            from sales_log sl left join sales_orders so on so.id = sl.order_id where sl.date between p_desde and p_hasta
          union all
          select sl.flavor_id, sl.sede, 0, sl.quantity * sl.unit_price
            from sales_log sl join sales_orders so on so.id = sl.order_id and so.payment_type = 'fiado'
            join deudas dx on dx.sale_order_id = so.id and dx.estado = 'pagada' and dx.pagada_en >= v_ini and dx.pagada_en < v_fin
        ) m group by 1, 2
      ) z),

    'gastos', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'fecha', g.fecha, 'sede', g.sede, 'categoria', g.categoria, 'concepto', g.concepto,
        'monto', g.monto, 'origen', g.origen, 'por', g.creado_por, 'editado', g.editado) order by g.fecha desc, g.creado_en desc), '[]'::jsonb)
      from gastos g where not g.anulado and g.fecha between p_desde and p_hasta),

    'recaudos', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'sede', r.sede, 'hasta', r.hasta, 'esperado', r.esperado, 'recogido', r.recogido,
        'diferencia', r.diferencia, 'nota', r.nota) order by r.hasta), '[]'::jsonb)
      from recaudos r where r.hasta >= v_ini and r.hasta < v_fin),

    'deudas', jsonb_build_object(
      'cobradas', (select coalesce(jsonb_agg(jsonb_build_object('sede', x.sede, 'monto', x.monto, 'personas', x.personas)), '[]'::jsonb) from (
          select d.sede, sum(d.monto) as monto, count(distinct lower(trim(d.nombre))) as personas from deudas d
          where d.estado = 'pagada' and d.pagada_en >= v_ini and d.pagada_en < v_fin group by d.sede) x),
      'nuevas', (select coalesce(sum(d.monto), 0) from deudas d where d.creada_en >= v_ini and d.creada_en < v_fin),
      'pendientes_al_cierre', (select coalesce(jsonb_agg(jsonb_build_object('nombre', d.nombre, 'sede', d.sede, 'monto', d.monto, 'desde', d.creada_en) order by d.creada_en), '[]'::jsonb)
          from deudas d where d.creada_en < v_fin and (d.estado = 'pendiente' or d.pagada_en >= v_fin))),

    -- Auditoría: correcciones de ventas, gastos editados o anulados, ajustes y conteos de inventario, envíos con diferencia y acciones del admin
    'auditoria', jsonb_build_object(
      'correcciones_venta', (select coalesce(jsonb_agg(jsonb_build_object('id', vc.id, 'cuando', vc.cuando, 'por', vc.por, 'motivo', vc.motivo, 'sede', o.sede,
          'fecha_venta', o.date, 'antes', vc.antes, 'despues', vc.despues) order by vc.cuando), '[]'::jsonb)
        from venta_correcciones vc join sales_orders o on o.id = vc.order_id where vc.cuando >= v_ini and vc.cuando < v_fin),
      'cambios_gasto', (select coalesce(jsonb_agg(jsonb_build_object('id', gc.id, 'cuando', gc.cuando, 'por', gc.por, 'tipo', gc.tipo, 'motivo', gc.motivo,
          'concepto', g.concepto, 'sede', g.sede, 'antes', gc.antes, 'despues', gc.despues) order by gc.cuando), '[]'::jsonb)
        from gasto_cambios gc join gastos g on g.id = gc.gasto_id where gc.cuando >= v_ini and gc.cuando < v_fin),
      'ajustes_inventario', (select coalesce(jsonb_agg(jsonb_build_object('id', ia.id, 'cuando', ia.created_at, 'flavor_id', ia.flavor_id, 'sede', ia.sede,
          'antes', ia.old_value, 'despues', ia.new_value, 'motivo', ia.reason, 'por', ia.adjusted_by) order by ia.created_at), '[]'::jsonb)
        from inventory_adjustments ia where ia.created_at >= v_ini and ia.created_at < v_fin and ia.reason is distinct from 'Conteo inicial, nueva etapa'),
      'conteos', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'fecha', c.fecha, 'sede', c.sede, 'tipo', c.tipo, 'por', c.hecho_por,
          'sabores', (select count(*) from conteo_items ci where ci.conteo_id = c.id),
          'diferencias', (select count(*) from conteo_items ci where ci.conteo_id = c.id and ci.contado <> ci.esperado),
          'contado', (select coalesce(sum(ci.contado), 0) from conteo_items ci where ci.conteo_id = c.id)) order by c.creado_en), '[]'::jsonb)
        from conteos c where c.creado_en >= v_ini and c.creado_en < v_fin),
      'envios_diferencia', (select coalesce(jsonb_agg(jsonb_build_object('reception_id', ae.reception_id, 'fecha_envio', ae.fecha_envio, 'estado', ae.status,
          'confirmado_en', ae.confirmado_en, 'por', ae.confirmado_por, 'motivo', ae.motivo, 'flavor_id', ae.flavor_id, 'enviado', ae.enviado,
          'recibido', ae.recibido, 'diferencia', ae.diferencia) order by ae.confirmado_en), '[]'::jsonb)
        from auditoria_envios ae where coalesce(ae.confirmado_en, ae.fecha_envio::timestamp at time zone 'America/Bogota') >= v_ini
          and coalesce(ae.confirmado_en, ae.fecha_envio::timestamp at time zone 'America/Bogota') < v_fin),
      'acciones_envio', (select coalesce(jsonb_agg(jsonb_build_object('id', aa.id, 'fecha_envio', aa.fecha_envio, 'tipo', aa.tipo, 'por', aa.por, 'cuando', aa.cuando,
          'motivo', aa.motivo, 'lineas', aa.lineas) order by aa.cuando), '[]'::jsonb)
        from auditoria_envios_acciones aa where aa.cuando >= v_ini and aa.cuando < v_fin)),

    'sabores_info', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'tipo', f.tipo, 'active', coalesce(f.active, false))), '[]'::jsonb) from flavors f),
    'usuarios', (select coalesce(jsonb_object_agg(p.user_id, coalesce(nullif(p.full_name, ''), p.username)), '{}'::jsonb) from profiles p)
  );
end $$;

-- Para la pantalla de Métricas (solo admin)
create or replace function reporte_periodo(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not has_role(auth.uid(), 'admin') then raise exception 'Solo el admin puede ver las métricas'; end if;
  return _reporte_periodo(p_desde, p_hasta);
end $$;

revoke all on function _reporte_periodo(date, date) from public, anon, authenticated;
grant execute on function _reporte_periodo(date, date) to service_role;
revoke all on function reporte_periodo(date, date) from public, anon;
grant execute on function reporte_periodo(date, date) to authenticated;

-- ============ Informes: bucket privado y generación automática ============
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('informes', 'informes', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;
-- El PDF lo sube la Edge Function con la llave de servicio; solo el admin puede descargarlo
create policy informes_ver_pdf on storage.objects for select to authenticated using (bucket_id = 'informes' and has_role(auth.uid(), 'admin'));

-- Token del cron: se genera aquí, vive solo en Vault (nunca en un archivo). El cron lo manda a la Edge Function y la función
-- lo verifica con cron_token_valido (que solo puede llamar la llave de servicio).
select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'informes_cron_token', 'Token con el que pg_cron autoriza la generación del informe quincenal')
where not exists (select 1 from vault.secrets where name = 'informes_cron_token');

create or replace function cron_token_valido(p_token text) returns boolean
language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'informes_cron_token' and decrypted_secret = p_token and p_token is not null and length(p_token) > 20)
$$;
revoke all on function cron_token_valido(text) from public, anon, authenticated;
grant execute on function cron_token_valido(text) to service_role;

-- Cierre de quincena: 00:05 (Bogotá) del día 16 (cierra 1–15) y del día 1 (cierra 16–fin de mes). Bogotá no tiene horario de verano: 05:05 UTC.
create extension if not exists pg_net;
select cron.unschedule('informe-quincenal-cierre') where exists (select 1 from cron.job where jobname = 'informe-quincenal-cierre');
select cron.schedule('informe-quincenal-cierre', '5 5 1,16 * *', $cron$
  select net.http_post(
    url := 'https://kzoxyeoavxfosctyaigz.supabase.co/functions/v1/generar-informe',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'informes_cron_token')),
    body := '{}'::jsonb,
    timeout_milliseconds := 90000);
$cron$);
