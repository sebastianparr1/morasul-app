-- Morasul Cream: migración 002 (Fase 3, Ventas). SOLO AGREGA. No modifica registrar_orden ni actualizar_orden.
-- Objetivo: que cada venta/corrección enviada desde el celular lleve un UUID y reenviarla nunca duplique,
-- y que cada corrección quede en venta_correcciones con quién, cuándo y por qué.

-- 1) Precios (se leen de la configuración, no del código)
insert into configuracion (clave, valor, descripcion) values
  ('precio_principal_crema','3000','Precio de la crema en Principal'),
  ('precio_principal_agua','2000','Precio del agua en Principal'),
  ('precio_gacha_crema','2000','Precio de la crema en Gacha'),
  ('precio_gacha_agua','1500','Precio del agua en Gacha'),
  ('precio_alterno_principal_crema','2000','Precio alterno de algunas cremas en Principal')
on conflict (clave) do nothing;

-- 2) Relación UUID del celular -> orden creada (evita duplicados al reenviar)
create table if not exists ventas_cliente (
  client_id uuid primary key,
  order_id uuid not null unique references sales_orders(id),
  creado_por uuid default auth.uid() references auth.users(id),
  creado_en timestamptz not null default now()
);
alter table ventas_cliente enable row level security;

-- 3) Sede permitida: admin las dos, Producción Principal, Venta Gacha, Observador ninguna
create or replace function sede_permitida(p_sede text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when has_role(auth.uid(),'admin') then true
    when has_role(auth.uid(),'production') then p_sede = 'principal'
    when has_role(auth.uid(),'seller') then p_sede = 'gacha'
    else false end
$$;

create or replace function orden_snapshot(p_order uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'total', o.total, 'efectivo', o.amount_cash, 'nequi', o.amount_nequi, 'llave', o.amount_llave,
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('flavor_id', l.flavor_id, 'quantity', l.quantity, 'unit_price', l.unit_price)
                         order by l.flavor_id) from sales_log l where l.order_id = o.id), '[]'::jsonb))
  from sales_orders o where o.id = p_order
$$;

-- 4) Vender (idempotente por p_client_id). Usa registrar_orden.
create or replace function registrar_venta(
  p_client_id uuid, p_sede text, p_creada timestamptz, p_lines jsonb,
  p_cash numeric, p_nequi numeric, p_llave numeric, p_observation text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_ts timestamptz; v_shift text;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not sede_permitida(p_sede) then raise exception 'No tienes permiso para vender en esta sede'; end if;
  perform pg_advisory_xact_lock(hashtext('venta:' || p_client_id::text));
  select order_id into v_id from ventas_cliente where client_id = p_client_id;
  if found then return v_id; end if;

  v_ts := least(coalesce(p_creada, now()), now());   -- hora real de la venta, aunque llegue tarde
  v_id := registrar_orden(((v_ts at time zone 'America/Bogota')::date), p_sede, p_lines, p_cash, p_nequi, p_llave, p_observation);
  v_shift := case when extract(hour from v_ts at time zone 'America/Bogota') < 12 then 'morning' else 'afternoon' end;
  update sales_orders set created_at = v_ts where id = v_id;
  update sales_log set created_at = v_ts, shift = v_shift where order_id = v_id;
  insert into ventas_cliente (client_id, order_id) values (p_client_id, v_id);
  return v_id;
end $$;

-- 5) Corregir (idempotente por p_correccion_id). Usa actualizar_orden y guarda antes/después/motivo.
--    p_venta_id puede ser el UUID del celular (venta aún sin enviar al reenviar en orden) o el id de la orden.
create or replace function corregir_venta(
  p_correccion_id uuid, p_venta_id uuid, p_lines jsonb,
  p_cash numeric, p_nequi numeric, p_llave numeric, p_motivo text, p_cuando timestamptz default now()
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_order uuid; o sales_orders%rowtype; v_antes jsonb; v_despues jsonb;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio'; end if;
  perform pg_advisory_xact_lock(hashtext('correccion:' || p_correccion_id::text));
  select order_id into v_order from venta_correcciones where id = p_correccion_id;
  if found then return v_order; end if;

  select order_id into v_order from ventas_cliente where client_id = p_venta_id;
  v_order := coalesce(v_order, p_venta_id);
  perform pg_advisory_xact_lock(hashtext('orden:' || v_order::text));
  select * into o from sales_orders where id = v_order;
  if not found then raise exception 'Venta no encontrada'; end if;
  if not sede_permitida(o.sede) then raise exception 'No tienes permiso para corregir ventas de esta sede'; end if;

  v_antes := orden_snapshot(v_order);
  perform actualizar_orden(v_order, p_lines, p_cash, p_nequi, p_llave, o.observation);
  v_despues := orden_snapshot(v_order);
  insert into venta_correcciones (id, order_id, motivo, antes, despues, por, cuando)
  values (p_correccion_id, v_order, trim(p_motivo), v_antes, v_despues, auth.uid(), least(coalesce(p_cuando, now()), now()));
  return v_order;
end $$;

revoke all on function registrar_venta(uuid, text, timestamptz, jsonb, numeric, numeric, numeric, text) from public, anon;
revoke all on function corregir_venta(uuid, uuid, jsonb, numeric, numeric, numeric, text, timestamptz) from public, anon;
revoke all on function sede_permitida(text) from public, anon;
revoke all on function orden_snapshot(uuid) from public, anon;
grant execute on function registrar_venta(uuid, text, timestamptz, jsonb, numeric, numeric, numeric, text) to authenticated;
grant execute on function corregir_venta(uuid, uuid, jsonb, numeric, numeric, numeric, text, timestamptz) to authenticated;
grant execute on function sede_permitida(text) to authenticated;

-- 6) Lectura (escritura solo por las funciones de arriba)
create policy ventas_cliente_read on ventas_cliente for select to authenticated using (
  has_role(auth.uid(),'admin') or has_role(auth.uid(),'production') or has_role(auth.uid(),'seller'));
create policy venta_correcciones_read on venta_correcciones for select to authenticated using (
  has_role(auth.uid(),'admin') or has_role(auth.uid(),'production') or has_role(auth.uid(),'seller'));
