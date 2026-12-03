# Revertir: descuento y excepción de precio (migración 022)

La 022 solo AGREGA columnas (con valor por defecto) y funciones nuevas, y reemplaza `registrar_venta`, `registrar_fiado`, `corregir_venta`, `anular_venta`, `orden_snapshot`, `reporte_periodo` e `historial_movimientos`.
Revertir devuelve esas funciones a su versión anterior (abajo, tal cual estaban). Las columnas nuevas **se dejan**: no estorban y conservan el registro de las ventas que ya tuvieron descuento.
**Antes de revertir**: publica de nuevo la versión de la app sin descuentos, o los botones nuevos fallarán. Si ya hay ventas con descuento, su `total` ya incluye el descuento: los pagos siguen cuadrando.

```sql
-- 1) Quitar las versiones nuevas (las firmas nuevas llevan un parámetro más)
drop function if exists public.registrar_venta(uuid, text, timestamptz, jsonb, numeric, numeric, numeric, text, jsonb);
drop function if exists public.registrar_fiado(uuid, text, timestamptz, jsonb, text, jsonb);
drop function if exists public.corregir_venta(uuid, uuid, jsonb, numeric, numeric, numeric, text, timestamptz, jsonb);

-- 2) registrar_venta (original)
CREATE OR REPLACE FUNCTION public.registrar_venta(p_client_id uuid, p_sede text, p_creada timestamp with time zone, p_lines jsonb, p_cash numeric, p_nequi numeric, p_llave numeric, p_observation text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_ts timestamptz; v_shift text; v_inactivo text;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not sede_permitida(p_sede) then raise exception 'No tienes permiso para vender en esta sede'; end if;
  perform pg_advisory_xact_lock(hashtext('venta:' || p_client_id::text));
  select order_id into v_id from ventas_cliente where client_id = p_client_id;
  if found then return v_id; end if;

  select f.name into v_inactivo from jsonb_array_elements(coalesce(p_lines,'[]'::jsonb)) x
    join flavors f on f.id = (x->>'flavor_id')::uuid where not coalesce(f.active, false) limit 1;
  if v_inactivo is not null then raise exception 'El sabor % ya no se vende', trim(v_inactivo); end if;

  v_ts := least(coalesce(p_creada, now()), now());
  v_id := registrar_orden(((v_ts at time zone 'America/Bogota')::date), p_sede, p_lines, p_cash, p_nequi, p_llave, p_observation);
  v_shift := case when extract(hour from v_ts at time zone 'America/Bogota') < 12 then 'morning' else 'afternoon' end;
  update sales_orders set created_at = v_ts where id = v_id;
  update sales_log set created_at = v_ts, shift = v_shift where order_id = v_id;
  insert into ventas_cliente (client_id, order_id) values (p_client_id, v_id);
  return v_id;
end $function$;
revoke all on function public.registrar_venta(uuid, text, timestamptz, jsonb, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.registrar_venta(uuid, text, timestamptz, jsonb, numeric, numeric, numeric, text) to authenticated;

-- 3) registrar_fiado (original)
CREATE OR REPLACE FUNCTION public.registrar_fiado(p_client_id uuid, p_sede text, p_creada timestamp with time zone, p_lines jsonb, p_nombre text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_ts timestamptz; v_total numeric := 0; l jsonb; v_shift text; v_inactivo text; v_nombre text := left(trim(coalesce(p_nombre, '')), 60);
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not sede_permitida(p_sede) then raise exception 'No tienes permiso para vender en esta sede'; end if;
  if v_nombre = '' then raise exception 'Escribe quién se lo lleva fiado'; end if;
  perform pg_advisory_xact_lock(hashtext('venta:' || p_client_id::text));
  select order_id into v_id from ventas_cliente where client_id = p_client_id;
  if found then return v_id; end if;
  if jsonb_array_length(coalesce(p_lines,'[]'::jsonb)) = 0 then raise exception 'La orden no tiene productos'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if (l->>'quantity')::int <= 0 or (l->>'unit_price')::numeric < 0 then raise exception 'Línea inválida'; end if;
    v_total := v_total + (l->>'quantity')::int * (l->>'unit_price')::numeric;
  end loop;
  if v_total <= 0 then raise exception 'El total debe ser mayor que 0'; end if;
  select f.name into v_inactivo from jsonb_array_elements(p_lines) x join flavors f on f.id = (x->>'flavor_id')::uuid where not coalesce(f.active, false) limit 1;
  if v_inactivo is not null then raise exception 'El sabor % ya no se vende', trim(v_inactivo); end if;

  v_ts := least(coalesce(p_creada, now()), now());
  v_shift := case when extract(hour from v_ts at time zone 'America/Bogota') < 12 then 'morning' else 'afternoon' end;
  insert into sales_orders (date, sede, total, payment_type, amount_cash, amount_nequi, amount_llave, observation, created_by, created_at)
  values ((v_ts at time zone 'America/Bogota')::date, p_sede, v_total, 'fiado', 0, 0, 0, null, auth.uid(), v_ts) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into sales_log (date, flavor_id, quantity, unit_price, shift, sede, observation, created_by, order_id, created_at)
    values ((v_ts at time zone 'America/Bogota')::date, (l->>'flavor_id')::uuid, (l->>'quantity')::int, (l->>'unit_price')::numeric, v_shift, p_sede, null, auth.uid(), v_id, v_ts);
  end loop;
  insert into deudas (sale_order_id, sede, nombre, monto, creada_por, creada_en) values (v_id, p_sede, v_nombre, v_total::int, auth.uid(), v_ts);
  insert into ventas_cliente (client_id, order_id) values (p_client_id, v_id);
  return v_id;
end $function$;
revoke all on function public.registrar_fiado(uuid, text, timestamptz, jsonb, text) from public, anon;
grant execute on function public.registrar_fiado(uuid, text, timestamptz, jsonb, text) to authenticated;

-- 4) corregir_venta (original)
CREATE OR REPLACE FUNCTION public.corregir_venta(p_correccion_id uuid, p_venta_id uuid, p_lines jsonb, p_cash numeric, p_nequi numeric, p_llave numeric, p_motivo text, p_cuando timestamp with time zone DEFAULT now())
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_order uuid; o sales_orders%rowtype; v_antes jsonb; v_despues jsonb;
  v_total numeric := 0; l jsonb; v_types int; v_viejos uuid[]; v_inactivo text; v_fiado boolean;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio'; end if;
  perform pg_advisory_xact_lock(hashtext('correccion:' || p_correccion_id::text));
  select order_id into v_order from venta_correcciones where id = p_correccion_id;
  if found then return v_order; end if;

  select order_id into v_order from ventas_cliente where client_id = p_venta_id;
  v_order := coalesce(v_order, p_venta_id);
  perform pg_advisory_xact_lock(hashtext('orden:' || v_order::text));
  select * into o from sales_orders where id = v_order for update;
  if not found then raise exception 'Venta no encontrada'; end if;
  if not sede_permitida(o.sede) then raise exception 'No tienes permiso para corregir ventas de esta sede'; end if;
  v_fiado := o.payment_type = 'fiado';
  if v_fiado and exists (select 1 from deudas where sale_order_id = v_order and estado = 'pagada') then
    raise exception 'Esta deuda ya está pagada; no se puede corregir la venta';
  end if;

  if jsonb_array_length(coalesce(p_lines,'[]'::jsonb)) = 0 then raise exception 'La venta no tiene productos'; end if;
  if coalesce(p_cash,0) < 0 or coalesce(p_nequi,0) < 0 or coalesce(p_llave,0) < 0 then raise exception 'Montos inválidos'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if (l->>'quantity')::int <= 0 or (l->>'unit_price')::numeric < 0 then raise exception 'Línea inválida'; end if;
    v_total := v_total + (l->>'quantity')::int * (l->>'unit_price')::numeric;
  end loop;
  if v_fiado then
    if coalesce(p_cash,0) + coalesce(p_nequi,0) + coalesce(p_llave,0) <> 0 then raise exception 'Una venta fiada no lleva pagos hasta que paguen'; end if;
    if v_total <= 0 then raise exception 'El total debe ser mayor que 0'; end if;
  elsif round(coalesce(p_cash,0) + coalesce(p_nequi,0) + coalesce(p_llave,0), 2) <> round(v_total, 2) then
    raise exception 'La suma de los pagos no coincide con el total (%)', v_total;
  end if;
  select f.name into v_inactivo from jsonb_array_elements(p_lines) x
    join flavors f on f.id = (x->>'flavor_id')::uuid
    where not coalesce(f.active, false)
      and not exists (select 1 from sales_log sl where sl.order_id = v_order and sl.flavor_id = f.id) limit 1;
  if v_inactivo is not null then raise exception 'El sabor % ya no se vende', trim(v_inactivo); end if;

  v_antes := orden_snapshot(v_order);
  select array_agg(distinct flavor_id) into v_viejos from sales_log where order_id = v_order;
  v_types := (case when p_cash > 0 then 1 else 0 end) + (case when p_nequi > 0 then 1 else 0 end) + (case when p_llave > 0 then 1 else 0 end);

  update sales_orders set total = v_total,
    payment_type = case when v_fiado then 'fiado' when v_types > 1 then 'mixto' else 'unico' end,
    amount_cash = coalesce(p_cash,0), amount_nequi = coalesce(p_nequi,0), amount_llave = coalesce(p_llave,0)
    where id = v_order;
  if v_fiado then update deudas set monto = v_total::int where sale_order_id = v_order and estado = 'pendiente'; end if;
  delete from sales_log where order_id = v_order;
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into sales_log (date, flavor_id, quantity, unit_price, shift, sede, observation, created_by, order_id, created_at)
    values (o.date, (l->>'flavor_id')::uuid, (l->>'quantity')::int, (l->>'unit_price')::numeric,
            case when extract(hour from o.created_at at time zone 'America/Bogota') < 12 then 'morning' else 'afternoon' end,
            o.sede, o.observation, o.created_by, v_order, o.created_at);
  end loop;
  insert into stock (flavor_id, sede, quantity, updated_at)
    select sc.flavor_id, sc.sede, sc.quantity_calculated, now() from stock_calculated sc
    where sc.sede = o.sede and sc.flavor_id = any(coalesce(v_viejos, '{}'))
  on conflict (flavor_id, sede) do update set quantity = excluded.quantity, updated_at = now();

  v_despues := orden_snapshot(v_order);
  insert into venta_correcciones (id, order_id, motivo, antes, despues, por, cuando)
  values (p_correccion_id, v_order, trim(p_motivo), v_antes, v_despues, auth.uid(), least(coalesce(p_cuando, now()), now()));
  return v_order;
end $function$;
revoke all on function public.corregir_venta(uuid, uuid, jsonb, numeric, numeric, numeric, text, timestamptz) from public, anon;
grant execute on function public.corregir_venta(uuid, uuid, jsonb, numeric, numeric, numeric, text, timestamptz) to authenticated;

-- 5) anular_venta (original)
CREATE OR REPLACE FUNCTION public.anular_venta(p_anulacion_id uuid, p_venta_id uuid, p_motivo text, p_cuando timestamp with time zone DEFAULT now())
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_order uuid; o sales_orders%rowtype; v_antes jsonb; v_despues jsonb; v_viejos uuid[]; v_deuda jsonb;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio'; end if;
  perform pg_advisory_xact_lock(hashtext('correccion:' || p_anulacion_id::text));
  select order_id into v_order from venta_correcciones where id = p_anulacion_id;
  if found then return v_order; end if;

  select order_id into v_order from ventas_cliente where client_id = p_venta_id;
  v_order := coalesce(v_order, p_venta_id);
  perform pg_advisory_xact_lock(hashtext('orden:' || v_order::text));
  select * into o from sales_orders where id = v_order for update;
  if not found then raise exception 'Venta no encontrada'; end if;
  if not sede_permitida(o.sede) then raise exception 'No tienes permiso para eliminar ventas de esta sede'; end if;
  if exists (select 1 from deudas where sale_order_id = v_order and estado = 'pagada') then
    raise exception 'Esta deuda ya está pagada; no se puede eliminar la venta';
  end if;
  if o.total = 0 and not exists (select 1 from sales_log where order_id = v_order) then return v_order; end if;

  v_antes := orden_snapshot(v_order);
  select jsonb_agg(jsonb_build_object('nombre', d.nombre, 'monto', d.monto)) into v_deuda from deudas d where d.sale_order_id = v_order;
  if v_deuda is not null then v_antes := v_antes || jsonb_build_object('deuda_cancelada', v_deuda); end if;
  select array_agg(distinct flavor_id) into v_viejos from sales_log where order_id = v_order;

  update sales_orders set total = 0, amount_cash = 0, amount_nequi = 0, amount_llave = 0 where id = v_order;
  delete from deudas where sale_order_id = v_order and estado = 'pendiente';
  delete from sales_log where order_id = v_order;
  insert into stock (flavor_id, sede, quantity, updated_at)
    select sc.flavor_id, sc.sede, sc.quantity_calculated, now() from stock_calculated sc
    where sc.sede = o.sede and sc.flavor_id = any(coalesce(v_viejos, '{}'))
  on conflict (flavor_id, sede) do update set quantity = excluded.quantity, updated_at = now();

  v_despues := orden_snapshot(v_order) || jsonb_build_object('anulada', true);
  insert into venta_correcciones (id, order_id, motivo, antes, despues, por, cuando)
  values (p_anulacion_id, v_order, trim(p_motivo), v_antes, v_despues, auth.uid(), least(coalesce(p_cuando, now()), now()));
  return v_order;
end $function$;

-- 6) orden_snapshot (original)
CREATE OR REPLACE FUNCTION public.orden_snapshot(p_order uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'total', o.total, 'efectivo', o.amount_cash, 'nequi', o.amount_nequi, 'llave', o.amount_llave,
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('flavor_id', l.flavor_id, 'quantity', l.quantity, 'unit_price', l.unit_price)
                         order by l.flavor_id) from sales_log l where l.order_id = o.id), '[]'::jsonb))
  from sales_orders o where o.id = p_order
$function$;

-- 7) reporte_periodo (original) y quitar lo agregado
CREATE OR REPLACE FUNCTION public.reporte_periodo(p_desde date, p_hasta date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_role(auth.uid(), 'admin') then raise exception 'Solo el admin puede ver las métricas'; end if;
  return _reporte_periodo(p_desde, p_hasta);
end $function$;
drop function if exists public._reporte_ajustes(date, date);

-- 8) historial_movimientos (original)
CREATE OR REPLACE FUNCTION public.historial_movimientos(p_desde date, p_hasta date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ini timestamptz; v_fin timestamptz; v_res jsonb;
begin
  if auth.uid() is null or not has_role(auth.uid(), 'admin') then raise exception 'Solo el admin puede ver el historial'; end if;
  if p_hasta < p_desde or p_hasta - p_desde > 366 then raise exception 'Rango de fechas inválido'; end if;
  v_ini := p_desde::timestamp at time zone 'America/Bogota';
  v_fin := (p_hasta + 1)::timestamp at time zone 'America/Bogota';

  select coalesce(jsonb_agg(m order by (m->>'cuando') desc), '[]'::jsonb) into v_res from (
    select * from (
      select jsonb_build_object('tipo','venta','id',o.id,'cuando',o.created_at,'sede',o.sede,'titulo','Venta',
        'detalle', coalesce(nullif(concat_ws(' + ',
            case when o.amount_cash  > 0 then 'Efectivo' end,
            case when o.amount_nequi > 0 then 'Nequi' end,
            case when o.amount_llave > 0 then 'Llave' end), ''), case when o.total = 0 then 'Anulada' else 'Fiado' end),
        'valor', o.total, 'unidad','$', 'por', o.created_by,
        'corregido', exists (select 1 from venta_correcciones vc where vc.order_id = o.id)) as m
      from sales_orders o where o.created_at >= v_ini and o.created_at < v_fin
      union all
      select jsonb_build_object('tipo','prod','id',pl.id,'cuando',pl.created_at,'sede','principal','flavor_id',pl.flavor_id,'titulo','',
        'detalle', coalesce('Lote ' || (select l.codigo from lotes l where l.production_log_id = pl.id limit 1), 'Producción'),
        'valor', pl.quantity, 'unidad','u', 'por', pl.created_by, 'corregido', false)
      from production_log pl where pl.created_at >= v_ini and pl.created_at < v_fin
      union all
      select jsonb_build_object('tipo','envio','id',r.id,'cuando',r.created_at,'sede','principal','titulo','Envío a Gacha',
        'detalle', case r.status when 'pendiente' then 'Por confirmar en Gacha' when 'confirmada' then 'Confirmado en Gacha' when 'editada' then 'Confirmado con diferencia' when 'devuelta' then 'Devuelto a Principal' else coalesce(r.status,'') end
                   || ' · ' || (select count(*) from reception_items ri where ri.reception_id = r.id) || ' sabores',
        'valor', (select coalesce(sum(ri.quantity_sent),0) from reception_items ri where ri.reception_id = r.id), 'unidad','u',
        'por', r.created_by, 'corregido', exists (select 1 from auditoria_envios_acciones a where a.reception_id = r.id))
      from receptions r where r.created_at >= v_ini and r.created_at < v_fin
      union all
      select jsonb_build_object('tipo','ajuste','id',ia.id,'cuando',ia.created_at,'sede',ia.sede,'flavor_id',ia.flavor_id,'antes',ia.old_value,'despues',ia.new_value,
        'titulo','',
        'detalle', 'Motivo: ' || coalesce(ia.reason,'—'), 'valor', ia.new_value, 'unidad','u', 'por', ia.adjusted_by, 'corregido', false)
      from inventory_adjustments ia where ia.created_at >= v_ini and ia.created_at < v_fin
    ) x order by (m->>'cuando') desc limit 500
  ) y;

  return jsonb_build_object('movimientos', v_res,
    'usuarios', (select coalesce(jsonb_object_agg(p.user_id, coalesce(nullif(p.full_name,''), p.username)), '{}'::jsonb) from profiles p));
end $function$;

-- 9) Ayudas internas nuevas (ya nadie las usa)
drop function if exists public._lineas_venta(text, jsonb, uuid);
drop function if exists public._descuento_nuevo(text, numeric, jsonb);
drop function if exists public.puede_ajustar_precio(text);
drop function if exists public.precio_de_lista(text, uuid);
```

Las columnas nuevas (`sales_log.precio_lista / excepcion_motivo / excepcion_por` y `sales_orders.subtotal / descuento / descuento_pct / descuento_motivo / descuento_por`) y la restricción `sales_orders_descuento_ck` se pueden dejar. No se borran datos.
