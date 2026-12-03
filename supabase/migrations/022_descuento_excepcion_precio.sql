-- Descuento sobre el total y excepción de precio por línea. Solo AGREGA columnas (con valor por defecto) y funciones; no cambia datos históricos.
-- Reglas (todas se validan AQUÍ, en el servidor):
--   * Precio de lista = configuracion.precio_<sede>_<crema|agua>. Una línea con otro precio solo se acepta como "excepción de precio":
--     solo admin, o Producción en ventas de Principal; con motivo; precio >= 0. Gacha y Observador reciben "No tienes permiso…".
--   * Descuento sobre el total (en pesos o en %): mismos permisos, con motivo, nunca mayor que el subtotal.
--   * sales_orders.total = subtotal - descuento = lo realmente cobrado. Pagos, recaudo, fiado y Panel ya usan total.
--   * Corrección: el % se recalcula, los pesos se conservan (se rechaza si superan el nuevo subtotal), el motivo y quién lo aplicó se
--     conservan; cambiar o quitar el descuento exige permiso y motivo. Una línea conserva su excepción solo si sabor y precio no cambian.
-- Para revertir: docs/14-revertir-descuentos.md

-- ---------- Columnas ----------
alter table public.sales_log
  add column if not exists precio_lista numeric,
  add column if not exists excepcion_motivo text,
  add column if not exists excepcion_por uuid;
alter table public.sales_orders
  add column if not exists subtotal numeric,
  add column if not exists descuento numeric not null default 0,
  add column if not exists descuento_pct numeric,
  add column if not exists descuento_motivo text,
  add column if not exists descuento_por uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sales_orders_descuento_ck') then
    alter table public.sales_orders add constraint sales_orders_descuento_ck check (descuento >= 0 and (descuento_pct is null or (descuento_pct > 0 and descuento_pct <= 100)));
  end if;
end $$;

-- ---------- Ayudas internas (nadie las llama desde la API) ----------
create or replace function public.puede_ajustar_precio(p_sede text) returns boolean
language sql stable security definer set search_path = public as $fn$
  select auth.uid() is not null and (
    has_role(auth.uid(), 'admin'::app_role)
    or (p_sede = 'principal' and has_role(auth.uid(), 'production'::app_role) and sede_permitida('principal')))
$fn$;

create or replace function public.precio_de_lista(p_sede text, p_flavor uuid) returns numeric
language sql stable security definer set search_path = public as $fn$
  select c.valor::numeric from flavors f join configuracion c on c.clave = 'precio_' || p_sede || '_' || lower(f.tipo) where f.id = p_flavor
$fn$;

-- Valida y normaliza las líneas: cada una queda con su precio de lista y, si cobra otro precio, su excepción (motivo y quién).
create or replace function public._lineas_venta(p_sede text, p_lines jsonb, p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare l jsonb; v_out jsonb := '[]'::jsonb; v_lista numeric; v_precio numeric; v_q int; v_flavor uuid; v_motivo text; v_prev sales_log%rowtype;
begin
  if jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 then raise exception 'La venta no tiene productos'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_flavor := (l->>'flavor_id')::uuid; v_q := (l->>'quantity')::int; v_precio := (l->>'unit_price')::numeric;
    if v_q is null or v_q <= 0 or v_precio is null or v_precio < 0 then raise exception 'Línea inválida'; end if;
    v_lista := precio_de_lista(p_sede, v_flavor);
    if v_lista is null then raise exception 'Falta el precio de lista de un sabor'; end if;
    if v_precio = v_lista then
      v_out := v_out || jsonb_build_object('flavor_id', v_flavor, 'quantity', v_q, 'unit_price', v_precio, 'precio_lista', v_lista, 'excepcion_motivo', null, 'excepcion_por', null);
      continue;
    end if;
    v_prev := null;
    if p_order is not null then
      select * into v_prev from sales_log where order_id = p_order and flavor_id = v_flavor and unit_price = v_precio limit 1;
    end if;
    if v_prev.id is not null then
      -- Misma línea de la venta original (mismo sabor y precio): conserva lo que ya tenía, sea excepción o una venta anterior a esta función
      v_out := v_out || jsonb_build_object('flavor_id', v_flavor, 'quantity', v_q, 'unit_price', v_precio, 'precio_lista', v_prev.precio_lista,
                                           'excepcion_motivo', v_prev.excepcion_motivo, 'excepcion_por', v_prev.excepcion_por);
      continue;
    end if;
    if not puede_ajustar_precio(p_sede) then raise exception 'No tienes permiso para cambiar el precio de venta'; end if;
    v_motivo := trim(coalesce(l->>'excepcion_motivo', ''));
    if v_motivo = '' then raise exception 'Falta el motivo de la excepción de precio'; end if;
    v_out := v_out || jsonb_build_object('flavor_id', v_flavor, 'quantity', v_q, 'unit_price', v_precio, 'precio_lista', v_lista,
                                         'excepcion_motivo', v_motivo, 'excepcion_por', auth.uid());
  end loop;
  return v_out;
end $fn$;

-- Descuento NUEVO sobre el total. Devuelve null si no hay descuento.
create or replace function public._descuento_nuevo(p_sede text, p_subtotal numeric, p_aj jsonb) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare v_pct numeric; v_pesos numeric; v_motivo text;
begin
  if p_aj is null then return null; end if;
  v_pct := nullif(p_aj->>'descuento_pct', '')::numeric;
  v_pesos := coalesce(nullif(p_aj->>'descuento', '')::numeric, 0);
  if v_pct is null and v_pesos <= 0 then return null; end if;
  if not puede_ajustar_precio(p_sede) then raise exception 'No tienes permiso para aplicar descuentos'; end if;
  v_motivo := trim(coalesce(p_aj->>'motivo', ''));
  if v_motivo = '' then raise exception 'Falta el motivo del descuento'; end if;
  if v_pct is not null then
    if v_pct <= 0 or v_pct > 100 then raise exception 'El porcentaje de descuento no es válido'; end if;
    v_pesos := round(p_subtotal * v_pct / 100);
  elsif v_pesos <> round(v_pesos) then raise exception 'El descuento debe ser en pesos enteros';
  end if;
  if v_pesos > p_subtotal then raise exception 'El descuento no puede ser mayor que el total'; end if;
  if v_pesos <= 0 then return null; end if;
  return jsonb_build_object('descuento', v_pesos, 'pct', v_pct, 'motivo', v_motivo, 'por', auth.uid());
end $fn$;

revoke all on function public.puede_ajustar_precio(text) from public, anon, authenticated;
revoke all on function public.precio_de_lista(text, uuid) from public, anon, authenticated;
revoke all on function public._lineas_venta(text, jsonb, uuid) from public, anon, authenticated;
revoke all on function public._descuento_nuevo(text, numeric, jsonb) from public, anon, authenticated;

-- ---------- registrar_venta (parámetro nuevo opcional: p_ajustes = {descuento, descuento_pct, motivo}) ----------
drop function if exists public.registrar_venta(uuid, text, timestamptz, jsonb, numeric, numeric, numeric, text);
create function public.registrar_venta(p_client_id uuid, p_sede text, p_creada timestamptz, p_lines jsonb, p_cash numeric, p_nequi numeric, p_llave numeric,
  p_observation text default null, p_ajustes jsonb default null) returns uuid
language plpgsql security definer set search_path = public as $fn$
declare v_id uuid; v_ts timestamptz; v_shift text; v_inactivo text; v_lin jsonb; l jsonb; v_sub numeric := 0; v_d jsonb; v_desc numeric := 0; v_total numeric; v_types int;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not sede_permitida(p_sede) then raise exception 'No tienes permiso para vender en esta sede'; end if;
  perform pg_advisory_xact_lock(hashtext('venta:' || p_client_id::text));
  select order_id into v_id from ventas_cliente where client_id = p_client_id;
  if found then return v_id; end if;

  select f.name into v_inactivo from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x
    join flavors f on f.id = (x->>'flavor_id')::uuid where not coalesce(f.active, false) limit 1;
  if v_inactivo is not null then raise exception 'El sabor % ya no se vende', trim(v_inactivo); end if;
  if coalesce(p_cash, 0) < 0 or coalesce(p_nequi, 0) < 0 or coalesce(p_llave, 0) < 0 then raise exception 'Montos inválidos'; end if;

  v_lin := _lineas_venta(p_sede, p_lines, null);
  for l in select * from jsonb_array_elements(v_lin) loop v_sub := v_sub + (l->>'quantity')::int * (l->>'unit_price')::numeric; end loop;
  v_d := _descuento_nuevo(p_sede, v_sub, p_ajustes);
  if v_d is not null then v_desc := (v_d->>'descuento')::numeric; end if;
  v_total := v_sub - v_desc;
  if round(coalesce(p_cash, 0) + coalesce(p_nequi, 0) + coalesce(p_llave, 0), 2) <> round(v_total, 2) then
    raise exception 'La suma de los pagos (%) no coincide con el total (%)', coalesce(p_cash, 0) + coalesce(p_nequi, 0) + coalesce(p_llave, 0), v_total;
  end if;

  v_ts := least(coalesce(p_creada, now()), now());
  v_shift := case when extract(hour from v_ts at time zone 'America/Bogota') < 12 then 'morning' else 'afternoon' end;
  v_types := (case when p_cash > 0 then 1 else 0 end) + (case when p_nequi > 0 then 1 else 0 end) + (case when p_llave > 0 then 1 else 0 end);
  insert into sales_orders (date, sede, total, subtotal, descuento, descuento_pct, descuento_motivo, descuento_por, payment_type, amount_cash, amount_nequi, amount_llave, observation, created_by, created_at)
  values ((v_ts at time zone 'America/Bogota')::date, p_sede, v_total, v_sub, v_desc, nullif(v_d->>'pct', '')::numeric, v_d->>'motivo', nullif(v_d->>'por', '')::uuid,
          case when v_types > 1 then 'mixto' else 'unico' end, coalesce(p_cash, 0), coalesce(p_nequi, 0), coalesce(p_llave, 0), nullif(trim(p_observation), ''), auth.uid(), v_ts)
  returning id into v_id;
  for l in select * from jsonb_array_elements(v_lin) loop
    insert into sales_log (date, flavor_id, quantity, unit_price, precio_lista, excepcion_motivo, excepcion_por, shift, sede, observation, created_by, order_id, created_at)
    values ((v_ts at time zone 'America/Bogota')::date, (l->>'flavor_id')::uuid, (l->>'quantity')::int, (l->>'unit_price')::numeric, nullif(l->>'precio_lista', '')::numeric,
            l->>'excepcion_motivo', nullif(l->>'excepcion_por', '')::uuid, v_shift, p_sede, nullif(trim(p_observation), ''), auth.uid(), v_id, v_ts);
  end loop;
  insert into ventas_cliente (client_id, order_id) values (p_client_id, v_id);
  return v_id;
end $fn$;
revoke all on function public.registrar_venta(uuid, text, timestamptz, jsonb, numeric, numeric, numeric, text, jsonb) from public, anon;
grant execute on function public.registrar_venta(uuid, text, timestamptz, jsonb, numeric, numeric, numeric, text, jsonb) to authenticated;

-- ---------- registrar_fiado ----------
drop function if exists public.registrar_fiado(uuid, text, timestamptz, jsonb, text);
create function public.registrar_fiado(p_client_id uuid, p_sede text, p_creada timestamptz, p_lines jsonb, p_nombre text, p_ajustes jsonb default null) returns uuid
language plpgsql security definer set search_path = public as $fn$
declare v_id uuid; v_ts timestamptz; v_total numeric; v_sub numeric := 0; v_desc numeric := 0; v_d jsonb; v_lin jsonb; l jsonb; v_shift text; v_inactivo text; v_nombre text := left(trim(coalesce(p_nombre, '')), 60);
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not sede_permitida(p_sede) then raise exception 'No tienes permiso para vender en esta sede'; end if;
  if v_nombre = '' then raise exception 'Escribe quién se lo lleva fiado'; end if;
  perform pg_advisory_xact_lock(hashtext('venta:' || p_client_id::text));
  select order_id into v_id from ventas_cliente where client_id = p_client_id;
  if found then return v_id; end if;
  select f.name into v_inactivo from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x join flavors f on f.id = (x->>'flavor_id')::uuid where not coalesce(f.active, false) limit 1;
  if v_inactivo is not null then raise exception 'El sabor % ya no se vende', trim(v_inactivo); end if;

  v_lin := _lineas_venta(p_sede, p_lines, null);
  for l in select * from jsonb_array_elements(v_lin) loop v_sub := v_sub + (l->>'quantity')::int * (l->>'unit_price')::numeric; end loop;
  v_d := _descuento_nuevo(p_sede, v_sub, p_ajustes);
  if v_d is not null then v_desc := (v_d->>'descuento')::numeric; end if;
  v_total := v_sub - v_desc;
  if v_total <= 0 then raise exception 'El total debe ser mayor que 0'; end if;

  v_ts := least(coalesce(p_creada, now()), now());
  v_shift := case when extract(hour from v_ts at time zone 'America/Bogota') < 12 then 'morning' else 'afternoon' end;
  insert into sales_orders (date, sede, total, subtotal, descuento, descuento_pct, descuento_motivo, descuento_por, payment_type, amount_cash, amount_nequi, amount_llave, observation, created_by, created_at)
  values ((v_ts at time zone 'America/Bogota')::date, p_sede, v_total, v_sub, v_desc, nullif(v_d->>'pct', '')::numeric, v_d->>'motivo', nullif(v_d->>'por', '')::uuid,
          'fiado', 0, 0, 0, null, auth.uid(), v_ts) returning id into v_id;
  for l in select * from jsonb_array_elements(v_lin) loop
    insert into sales_log (date, flavor_id, quantity, unit_price, precio_lista, excepcion_motivo, excepcion_por, shift, sede, observation, created_by, order_id, created_at)
    values ((v_ts at time zone 'America/Bogota')::date, (l->>'flavor_id')::uuid, (l->>'quantity')::int, (l->>'unit_price')::numeric, nullif(l->>'precio_lista', '')::numeric,
            l->>'excepcion_motivo', nullif(l->>'excepcion_por', '')::uuid, v_shift, p_sede, null, auth.uid(), v_id, v_ts);
  end loop;
  insert into deudas (sale_order_id, sede, nombre, monto, creada_por, creada_en) values (v_id, p_sede, v_nombre, v_total::int, auth.uid(), v_ts);
  insert into ventas_cliente (client_id, order_id) values (p_client_id, v_id);
  return v_id;
end $fn$;
revoke all on function public.registrar_fiado(uuid, text, timestamptz, jsonb, text, jsonb) from public, anon;
grant execute on function public.registrar_fiado(uuid, text, timestamptz, jsonb, text, jsonb) to authenticated;

-- ---------- orden_snapshot: ahora incluye subtotal, descuento y excepciones (las correcciones anteriores no los tienen: la app lo tolera) ----------
create or replace function public.orden_snapshot(p_order uuid) returns jsonb
language sql stable security definer set search_path = public as $fn$
  select jsonb_build_object(
    'total', o.total, 'subtotal', o.subtotal, 'descuento', o.descuento, 'descuento_pct', o.descuento_pct, 'descuento_motivo', o.descuento_motivo, 'descuento_por', o.descuento_por,
    'efectivo', o.amount_cash, 'nequi', o.amount_nequi, 'llave', o.amount_llave,
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('flavor_id', l.flavor_id, 'quantity', l.quantity, 'unit_price', l.unit_price,
                                                            'precio_lista', l.precio_lista, 'excepcion_motivo', l.excepcion_motivo, 'excepcion_por', l.excepcion_por)
                         order by l.flavor_id) from sales_log l where l.order_id = o.id), '[]'::jsonb))
  from sales_orders o where o.id = p_order
$fn$;

-- ---------- corregir_venta ----------
drop function if exists public.corregir_venta(uuid, uuid, jsonb, numeric, numeric, numeric, text, timestamptz);
create function public.corregir_venta(p_correccion_id uuid, p_venta_id uuid, p_lines jsonb, p_cash numeric, p_nequi numeric, p_llave numeric, p_motivo text,
  p_cuando timestamptz default now(), p_ajustes jsonb default null) returns uuid
language plpgsql security definer set search_path = public as $fn$
declare
  v_order uuid; o sales_orders%rowtype; v_antes jsonb; v_despues jsonb; v_lin jsonb; l jsonb; v_sub numeric := 0; v_total numeric; v_types int; v_viejos uuid[]; v_inactivo text; v_fiado boolean;
  v_desc numeric := 0; v_pct numeric; v_dmotivo text; v_dpor uuid; v_d jsonb;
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
  if coalesce(p_cash, 0) < 0 or coalesce(p_nequi, 0) < 0 or coalesce(p_llave, 0) < 0 then raise exception 'Montos inválidos'; end if;

  select f.name into v_inactivo from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x
    join flavors f on f.id = (x->>'flavor_id')::uuid
    where not coalesce(f.active, false)
      and not exists (select 1 from sales_log sl where sl.order_id = v_order and sl.flavor_id = f.id) limit 1;
  if v_inactivo is not null then raise exception 'El sabor % ya no se vende', trim(v_inactivo); end if;

  v_lin := _lineas_venta(o.sede, p_lines, v_order);
  for l in select * from jsonb_array_elements(v_lin) loop v_sub := v_sub + (l->>'quantity')::int * (l->>'unit_price')::numeric; end loop;

  -- Descuento: sin p_ajustes se conserva el que tenía; {"quitar":true} lo elimina; con valores lo cambia (o lo deja igual si es el mismo)
  if p_ajustes is null then
    if o.descuento > 0 then
      v_pct := o.descuento_pct; v_dmotivo := o.descuento_motivo; v_dpor := o.descuento_por;
      v_desc := case when v_pct is not null then round(v_sub * v_pct / 100) else o.descuento end;
    end if;
  elsif coalesce(p_ajustes->>'quitar', '') = 'true' then
    v_desc := 0;
  else
    v_d := _descuento_nuevo(o.sede, v_sub, p_ajustes);
    if v_d is not null then
      v_desc := (v_d->>'descuento')::numeric; v_pct := nullif(v_d->>'pct', '')::numeric; v_dmotivo := v_d->>'motivo'; v_dpor := auth.uid();
      if o.descuento > 0 and ((v_pct is not null and v_pct is not distinct from o.descuento_pct) or (v_pct is null and o.descuento_pct is null and v_desc = o.descuento)) then
        v_dmotivo := o.descuento_motivo; v_dpor := o.descuento_por; -- el mismo descuento: conserva quién lo aplicó y por qué
      end if;
    end if;
  end if;
  if v_desc > v_sub then raise exception 'El descuento (%) es mayor que el nuevo total (%); bájalo o quítalo', v_desc, v_sub; end if;
  if v_desc <= 0 then v_desc := 0; v_pct := null; v_dmotivo := null; v_dpor := null; end if;
  v_total := v_sub - v_desc;

  if v_fiado then
    if coalesce(p_cash, 0) + coalesce(p_nequi, 0) + coalesce(p_llave, 0) <> 0 then raise exception 'Una venta fiada no lleva pagos hasta que paguen'; end if;
    if v_total <= 0 then raise exception 'El total debe ser mayor que 0'; end if;
  elsif round(coalesce(p_cash, 0) + coalesce(p_nequi, 0) + coalesce(p_llave, 0), 2) <> round(v_total, 2) then
    raise exception 'La suma de los pagos no coincide con el total (%)', v_total;
  end if;

  v_antes := orden_snapshot(v_order);
  select array_agg(distinct flavor_id) into v_viejos from sales_log where order_id = v_order;
  v_types := (case when p_cash > 0 then 1 else 0 end) + (case when p_nequi > 0 then 1 else 0 end) + (case when p_llave > 0 then 1 else 0 end);

  update sales_orders set total = v_total, subtotal = v_sub, descuento = v_desc, descuento_pct = v_pct, descuento_motivo = v_dmotivo, descuento_por = v_dpor,
    payment_type = case when v_fiado then 'fiado' when v_types > 1 then 'mixto' else 'unico' end,
    amount_cash = coalesce(p_cash, 0), amount_nequi = coalesce(p_nequi, 0), amount_llave = coalesce(p_llave, 0)
    where id = v_order;
  if v_fiado then update deudas set monto = v_total::int where sale_order_id = v_order and estado = 'pendiente'; end if;
  delete from sales_log where order_id = v_order;
  for l in select * from jsonb_array_elements(v_lin) loop
    insert into sales_log (date, flavor_id, quantity, unit_price, precio_lista, excepcion_motivo, excepcion_por, shift, sede, observation, created_by, order_id, created_at)
    values (o.date, (l->>'flavor_id')::uuid, (l->>'quantity')::int, (l->>'unit_price')::numeric, nullif(l->>'precio_lista', '')::numeric,
            l->>'excepcion_motivo', nullif(l->>'excepcion_por', '')::uuid,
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
end $fn$;
revoke all on function public.corregir_venta(uuid, uuid, jsonb, numeric, numeric, numeric, text, timestamptz, jsonb) from public, anon;
grant execute on function public.corregir_venta(uuid, uuid, jsonb, numeric, numeric, numeric, text, timestamptz, jsonb) to authenticated;

-- ---------- anular_venta: una venta eliminada deja de contar también su descuento ----------
create or replace function public.anular_venta(p_anulacion_id uuid, p_venta_id uuid, p_motivo text, p_cuando timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $fn$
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

  update sales_orders set total = 0, subtotal = 0, descuento = 0, descuento_pct = null, descuento_motivo = null, descuento_por = null,
    amount_cash = 0, amount_nequi = 0, amount_llave = 0 where id = v_order;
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
end $fn$;

-- ---------- Informes y Métricas: brutas, excepciones, descuentos y netas ----------
-- bruto = a precio de lista; excepciones = lista - cobrado (puede ser negativa si se cobró más); neto = total cobrado = bruto - excepciones - descuentos
create or replace function public._reporte_ajustes(p_desde date, p_hasta date) returns jsonb
language sql stable security definer set search_path = public as $fn$
  with v as (
    select o.id, o.date, o.sede, o.total, o.descuento, x.bruto, x.excep, x.n_exc
    from sales_orders o
    cross join lateral (select coalesce(sum(l.quantity * coalesce(l.precio_lista, l.unit_price)), 0) as bruto,
                               coalesce(sum(l.quantity * (coalesce(l.precio_lista, l.unit_price) - l.unit_price)), 0) as excep,
                               count(*) filter (where l.excepcion_motivo is not null) as n_exc, count(*) as n_lin
                        from sales_log l where l.order_id = o.id) x
    where o.date between p_desde and p_hasta and x.n_lin > 0)
  select jsonb_build_object(
    'sedes', coalesce((select jsonb_agg(jsonb_build_object('sede', sede, 'ventas', n, 'bruto', bruto, 'excepciones', excep, 'descuentos', dsc, 'neto', neto, 'con_descuento', n_d, 'con_excepcion', n_e)
                                        order by sede)
                       from (select sede, count(*) n, sum(bruto) bruto, sum(excep) excep, sum(descuento) dsc, sum(total) neto, count(*) filter (where descuento > 0) n_d, count(*) filter (where n_exc > 0) n_e from v group by sede) s), '[]'::jsonb),
    'dias', coalesce((select jsonb_agg(jsonb_build_object('fecha', date, 'sede', sede, 'ventas', n, 'bruto', bruto, 'excepciones', excep, 'descuentos', dsc, 'neto', neto, 'con_descuento', n_d, 'con_excepcion', n_e)
                                       order by date, sede)
                      from (select date, sede, count(*) n, sum(bruto) bruto, sum(excep) excep, sum(descuento) dsc, sum(total) neto, count(*) filter (where descuento > 0) n_d, count(*) filter (where n_exc > 0) n_e from v group by date, sede) d), '[]'::jsonb))
$fn$;
revoke all on function public._reporte_ajustes(date, date) from public, anon, authenticated;

create or replace function public.reporte_periodo(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
begin
  if not has_role(auth.uid(), 'admin') then raise exception 'Solo el admin puede ver las métricas'; end if;
  return _reporte_periodo(p_desde, p_hasta) || jsonb_build_object('ajustes_precio', _reporte_ajustes(p_desde, p_hasta));
end $fn$;

-- ---------- historial_movimientos: una venta con 100 % de descuento no es una venta anulada ----------
create or replace function public.historial_movimientos(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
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
            case when o.amount_llave > 0 then 'Llave' end), ''),
          case when o.total = 0 and not exists (select 1 from sales_log sl where sl.order_id = o.id) then 'Anulada'
               when o.total = 0 then 'Sin cobro (descuento total)'
               else 'Fiado' end),
        'valor', o.total, 'unidad','$', 'por', o.created_by,
        'corregido', exists (select 1 from venta_correcciones vc where vc.order_id = o.id),
        'con_descuento', o.descuento > 0,
        'con_excepcion', exists (select 1 from sales_log sl where sl.order_id = o.id and sl.excepcion_motivo is not null)) as m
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
end $fn$;
