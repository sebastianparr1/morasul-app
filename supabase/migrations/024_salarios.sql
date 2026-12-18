-- 024: pestaña Salarios (solo admin). Solo AGREGA: dos claves en configuracion y la función salarios_mes.
-- configuracion solo la lee el admin salvo precio_*, stock_bajo_umbral y dias_alerta_vencimiento (política config_read), así que estas claves quedan privadas.

insert into public.configuracion (clave, valor, descripcion) values
  ('salario_produccion_por_helado', '500', 'Salario de producción: pesos por cada helado producido en el mes'),
  ('salario_admin_porcentaje', '5', 'Salario admin: porcentaje de lo recaudado en el mes')
on conflict (clave) do nothing;

-- Todo se calcula aquí, en el servidor. Solo el admin puede ejecutarla (las demás cuentas reciben un error).
-- Reglas:
--  * Helados producidos = aportes de producción (lote_aportes.fecha) dentro del mes, de lotes que existen (los eliminados ya no tienen aportes) e incluyendo retirados.
--    Sin uniones de lotes de meses distintos, es igual a sumar lotes.cantidad por fecha_fabricacion.
--  * Recaudado = dinero de las ventas de ambas sedes: pagos de sales_orders por su fecha (ventas con descuento o excepción y ventas corregidas ya traen el monto real)
--    + deudas fiadas por el día en que se PAGAN (hora de Bogotá). No usa la tabla recaudos.
--  * Gastos = tabla gastos de ambas sedes por la fecha del gasto, sin las anuladas y con las ediciones ya aplicadas (se editan en la misma fila). Se restan en la cifra principal.
--  * Queda en Morasul = recaudado − salario producción − salario admin − gastos. Puede ser negativo.
create or replace function public.salarios_mes(p_mes date) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare
  v_hoy date := (now() at time zone 'America/Bogota')::date;
  v_ini date; v_fin date; v_ts_ini timestamptz; v_ts_fin timestamptz;
  v_valor numeric; v_pct numeric;
  v_helados int; v_lotes int; v_sal_prod numeric;
  s text; v_v numeric; v_d numeric; v_sedes jsonb := '{}'::jsonb; v_rec numeric := 0;
  v_sal_admin numeric; v_queda numeric; v_gastos numeric; v_ngastos int; v_etapa date; v_gdesde date;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not has_role(auth.uid(), 'admin') then raise exception 'Solo el administrador puede ver los salarios'; end if;
  if p_mes is null then raise exception 'Elige un mes'; end if;
  v_ini := date_trunc('month', p_mes)::date;
  if v_ini > date_trunc('month', v_hoy)::date then raise exception 'Ese mes todavía no empieza'; end if;
  v_fin := (v_ini + interval '1 month' - interval '1 day')::date;
  v_ts_ini := v_ini::timestamp at time zone 'America/Bogota';
  v_ts_fin := (v_fin + 1)::timestamp at time zone 'America/Bogota';

  select valor::numeric into v_valor from configuracion where clave = 'salario_produccion_por_helado';
  select valor::numeric into v_pct from configuracion where clave = 'salario_admin_porcentaje';
  if v_valor is null or v_pct is null then raise exception 'Falta configurar el salario en la tabla configuracion'; end if;

  select coalesce(sum(a.cantidad), 0)::int, count(distinct a.lote_id)::int into v_helados, v_lotes
    from lote_aportes a join lotes l on l.id = a.lote_id where a.fecha between v_ini and v_fin;
  v_sal_prod := round(v_helados * v_valor);

  foreach s in array array['principal', 'gacha'] loop
    select coalesce(sum(o.amount_cash + o.amount_nequi + o.amount_llave), 0) into v_v
      from sales_orders o where o.sede = s and o.date between v_ini and v_fin;
    select coalesce(sum(d.monto), 0) into v_d
      from deudas d where d.sede = s and d.estado = 'pagada' and d.pagada_en >= v_ts_ini and d.pagada_en < v_ts_fin;
    v_sedes := v_sedes || jsonb_build_object(s, jsonb_build_object('ventas', v_v, 'deudas_cobradas', v_d, 'total', v_v + v_d));
    v_rec := v_rec + v_v + v_d;
  end loop;

  v_sal_admin := round(v_rec * v_pct / 100);
  select coalesce(sum(g.monto), 0), count(*)::int into v_gastos, v_ngastos from gastos g where not g.anulado and g.fecha between v_ini and v_fin;
  v_queda := v_rec - v_sal_prod - v_sal_admin - v_gastos;
  select min((valor::timestamptz at time zone 'America/Bogota')::date) into v_etapa from configuracion where clave in ('etapa_inicio_principal', 'etapa_inicio_gacha');
  v_gdesde := least(v_etapa, (select min(g.fecha) from gastos g where not g.anulado));

  return jsonb_build_object(
    'mes', v_ini, 'desde', v_ini, 'hasta', v_fin, 'en_curso', v_fin >= v_hoy, 'calculado_en', now(),
    'produccion', jsonb_build_object('helados', v_helados, 'lotes', v_lotes, 'valor_por_helado', v_valor, 'salario', v_sal_prod),
    'recaudado', jsonb_build_object('total', v_rec, 'sedes', v_sedes),
    'admin', jsonb_build_object('porcentaje', v_pct, 'salario', v_sal_admin),
    'queda_morasul', v_queda,
    'gastos', jsonb_build_object('total', v_gastos, 'cantidad', v_ngastos,
        'sin_registro', v_gdesde is null or v_fin < v_gdesde, 'parcial', v_gdesde is not null and v_gdesde > v_ini and v_gdesde <= v_fin, 'desde', v_gdesde));
end $fn$;

revoke all on function public.salarios_mes(date) from public, anon;
grant execute on function public.salarios_mes(date) to authenticated;
