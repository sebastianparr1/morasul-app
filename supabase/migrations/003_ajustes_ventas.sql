-- Morasul Cream: migración 003 (ajustes de la Fase 3). No borra ni renombra tablas, columnas ni triggers.
-- Reemplaza solo funciones creadas en la 002 (registrar_venta y corregir_venta) y quita la clave de precio alterno.

-- 1) Precios fijos: solo los cuatro. Los edita únicamente el admin (política config_admin de la 001; todos los demás solo leen).
delete from configuracion where clave = 'precio_alterno_principal_crema';

-- 2) Vender: igual que antes, pero no acepta sabores inactivos (p. ej. "Mora mini").
create or replace function registrar_venta(
  p_client_id uuid, p_sede text, p_creada timestamptz, p_lines jsonb,
  p_cash numeric, p_nequi numeric, p_llave numeric, p_observation text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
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
end $$;

-- 3) Corregir: cualquiera con permiso sobre la sede de la venta (admin: todas). actualizar_orden solo deja corregir
--    al creador, así que la misma actualización se hace aquí con el permiso por sede. Conserva fecha, hora y autor
--    original de la venta, y guarda antes/después/motivo en venta_correcciones. Una venta vieja con un sabor
--    inactivo se puede corregir; no se puede agregar un sabor inactivo nuevo.
create or replace function corregir_venta(
  p_correccion_id uuid, p_venta_id uuid, p_lines jsonb,
  p_cash numeric, p_nequi numeric, p_llave numeric, p_motivo text, p_cuando timestamptz default now()
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_order uuid; o sales_orders%rowtype; v_antes jsonb; v_despues jsonb;
  v_total numeric := 0; l jsonb; v_types int; v_viejos uuid[]; v_inactivo text;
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

  if jsonb_array_length(coalesce(p_lines,'[]'::jsonb)) = 0 then raise exception 'La venta no tiene productos'; end if;
  if coalesce(p_cash,0) < 0 or coalesce(p_nequi,0) < 0 or coalesce(p_llave,0) < 0 then raise exception 'Montos inválidos'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if (l->>'quantity')::int <= 0 or (l->>'unit_price')::numeric < 0 then raise exception 'Línea inválida'; end if;
    v_total := v_total + (l->>'quantity')::int * (l->>'unit_price')::numeric;
  end loop;
  if round(coalesce(p_cash,0) + coalesce(p_nequi,0) + coalesce(p_llave,0), 2) <> round(v_total, 2) then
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

  update sales_orders set total = v_total, payment_type = case when v_types > 1 then 'mixto' else 'unico' end,
    amount_cash = coalesce(p_cash,0), amount_nequi = coalesce(p_nequi,0), amount_llave = coalesce(p_llave,0)
    where id = v_order;
  delete from sales_log where order_id = v_order;
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into sales_log (date, flavor_id, quantity, unit_price, shift, sede, observation, created_by, order_id, created_at)
    values (o.date, (l->>'flavor_id')::uuid, (l->>'quantity')::int, (l->>'unit_price')::numeric,
            case when extract(hour from o.created_at at time zone 'America/Bogota') < 12 then 'morning' else 'afternoon' end,
            o.sede, o.observation, o.created_by, v_order, o.created_at);
  end loop;
  -- Los sabores que salieron de la venta ya no disparan el trigger de stock: se refresca la tabla stock a mano
  insert into stock (flavor_id, sede, quantity, updated_at)
    select sc.flavor_id, sc.sede, sc.quantity_calculated, now() from stock_calculated sc
    where sc.sede = o.sede and sc.flavor_id = any(coalesce(v_viejos, '{}'))
  on conflict (flavor_id, sede) do update set quantity = excluded.quantity, updated_at = now();

  v_despues := orden_snapshot(v_order);
  insert into venta_correcciones (id, order_id, motivo, antes, despues, por, cuando)
  values (p_correccion_id, v_order, trim(p_motivo), v_antes, v_despues, auth.uid(), least(coalesce(p_cuando, now()), now()));
  return v_order;
end $$;
