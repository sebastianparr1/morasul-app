-- Morasul Cream: migración 005 (Fase 5, Envíos y pedidos). SOLO AGREGA. No toca receptions, reception_items ni sus políticas/triggers.
-- Principal -> Gacha: crear_envio (Principal/admin, necesita señal), confirmar_envio (Gacha/admin, funciona desde la cola sin señal),
-- crear_pedido (Gacha/admin, desde la cola), despachar_pedido (Principal/admin, necesita señal; crea el envío y lo enlaza con reception_id).
-- Estados de receptions que ya usa la vista stock_calculated: 'pendiente' -> 'confirmada' | 'editada' (con diferencia, motivo en edit_reason).

-- 1) UUID del celular -> lo que creó (reenviar nunca duplica)
create table if not exists envios_cliente (
  client_id uuid primary key,
  reception_id uuid not null unique references receptions(id),
  creado_por uuid default auth.uid() references auth.users(id),
  creado_en timestamptz not null default now()
);
create table if not exists pedidos_cliente (
  client_id uuid primary key,
  pedido_id uuid not null unique references pedidos(id),
  creado_por uuid default auth.uid() references auth.users(id),
  creado_en timestamptz not null default now()
);
-- Quién confirmó, cuándo (hora real en el celular), con qué motivo y si hubo diferencia. Insumo de la Auditoría del informe.
create table if not exists envio_confirmaciones (
  id uuid primary key,                       -- UUID de la cola del celular
  reception_id uuid not null unique references receptions(id),
  confirmado_por uuid default auth.uid() references auth.users(id),
  confirmado_en timestamptz not null,
  hubo_diferencia boolean not null,
  motivo text,
  recibido_en timestamptz not null default now()
);
alter table envios_cliente enable row level security;
alter table pedidos_cliente enable row level security;
alter table envio_confirmaciones enable row level security;
create policy envio_confirmaciones_admin on envio_confirmaciones for select to authenticated using (has_role(auth.uid(),'admin'));

-- 2) Políticas de pedidos y pedido_items (matriz de design/Roles.dc.html):
--    piden: Venta y admin. Despachan: Producción y admin. Leen: Venta, Producción y admin (el Observador no).
create policy pedidos_read on pedidos for select to authenticated using (
  has_role(auth.uid(),'admin') or has_role(auth.uid(),'production') or has_role(auth.uid(),'seller'));
create policy pedidos_insert on pedidos for insert to authenticated with check (
  (has_role(auth.uid(),'admin') or has_role(auth.uid(),'seller')) and pedido_por = auth.uid() and estado = 'pedido');
create policy pedidos_despachar on pedidos for update to authenticated
  using (has_role(auth.uid(),'admin') or has_role(auth.uid(),'production'))
  with check (has_role(auth.uid(),'admin') or has_role(auth.uid(),'production'));
create policy pedido_items_read on pedido_items for select to authenticated using (
  has_role(auth.uid(),'admin') or has_role(auth.uid(),'production') or has_role(auth.uid(),'seller'));
create policy pedido_items_insert on pedido_items for insert to authenticated with check (
  (has_role(auth.uid(),'admin') or has_role(auth.uid(),'seller'))
  and exists (select 1 from pedidos p where p.id = pedido_id and p.pedido_por = auth.uid() and p.estado = 'pedido'));

-- 3) Alertas de la campana guardadas en la base (diferencias de envío, pedidos incompletos): cada quien ve las de su rol
create policy alertas_read on alertas for select to authenticated using (
  exists (select 1 from user_roles ur where ur.user_id = auth.uid() and ur.role::text = any(para_roles)));
create policy alertas_leidas_read on alertas_leidas for select to authenticated using (user_id = auth.uid());
create policy alertas_leidas_insert on alertas_leidas for insert to authenticated with check (user_id = auth.uid());

-- 4) Auditoría: lista de lo enviado vs recibido con diferencia (incluye los envíos 'editada' anteriores). La lee el informe quincenal.
create or replace view auditoria_envios with (security_invoker = true) as
select r.id as reception_id, r.date as fecha_envio, r.status, r.confirmed_at as confirmado_en, r.confirmed_by as confirmado_por,
       r.edit_reason as motivo, ri.flavor_id, ri.quantity_sent as enviado, ri.quantity_received as recibido,
       ri.quantity_received - ri.quantity_sent as diferencia
from receptions r join reception_items ri on ri.reception_id = r.id
where r.status in ('confirmada','editada') and ri.quantity_received is distinct from ri.quantity_sent;

-- 5) Crear la recepción pendiente (interna). No se puede enviar más de lo que hay en Principal,
--    descontando lo que ya va en envíos pendientes (la vista solo resta de Principal cuando Gacha confirma).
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
    select coalesce((select sc.quantity_calculated from stock_calculated sc where sc.flavor_id = agg.fid and sc.sede = 'principal'), 0)
         - coalesce((select sum(ri.quantity_sent) from reception_items ri join receptions r on r.id = ri.reception_id
                     where r.status = 'pendiente' and ri.flavor_id = agg.fid), 0)
      into v_disp;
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

-- 6) Crear un envío (Principal y admin)
create or replace function crear_envio(p_client_id uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(),'admin') or has_role(auth.uid(),'production')) then raise exception 'Sin permiso para crear envíos'; end if;
  perform pg_advisory_xact_lock(hashtext('envio:' || p_client_id::text));
  select reception_id into v_id from envios_cliente where client_id = p_client_id;
  if found then return v_id; end if;
  v_id := _crear_recepcion(p_items);
  insert into envios_cliente (client_id, reception_id) values (p_client_id, v_id);
  return v_id;
end $$;

-- 7) Confirmar un envío recibido (Gacha y admin). Idempotente; si ya estaba confirmado no hace nada ni falla.
--    Una diferencia NO bloquea: se guarda quantity_received, el envío pasa a 'editada' con el motivo y se avisa al admin.
create or replace function confirmar_envio(
  p_confirm_id uuid, p_reception_id uuid, p_items jsonb, p_motivo text default null,
  p_cuando timestamptz default now(), p_detalle text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare r receptions; v_diff boolean := false; v_motivo text; v_det text; v_ts timestamptz; v_rec int; ri reception_items;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(),'admin') or has_role(auth.uid(),'seller')) then raise exception 'Sin permiso para confirmar envíos'; end if;
  perform pg_advisory_xact_lock(hashtext('confirmar:' || p_reception_id::text));
  if exists (select 1 from envio_confirmaciones where id = p_confirm_id) then return p_reception_id; end if;
  select * into r from receptions where id = p_reception_id for update;
  if r.id is null then raise exception 'Envío no encontrado'; end if;
  if r.status <> 'pendiente' then return p_reception_id; end if;   -- ya lo confirmó otro celular

  v_ts := least(coalesce(p_cuando, now()), now());
  -- ¿hay diferencia? (lo que no viene en p_items se toma como recibido completo)
  for ri in select * from reception_items where reception_id = p_reception_id loop
    v_rec := null;
    select (e->>'quantity_received')::int into v_rec from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) e where (e->>'flavor_id')::uuid = ri.flavor_id limit 1;
    v_rec := coalesce(v_rec, ri.quantity_sent);
    if v_rec < 0 then raise exception 'Cantidad recibida inválida'; end if;
    if v_rec <> ri.quantity_sent then v_diff := true; end if;
  end loop;
  v_motivo := case when v_diff then coalesce(nullif(trim(p_motivo), ''), 'Sin motivo indicado') else null end;

  -- Primero el estado (la vista de stock solo cuenta envíos confirmados), luego las cantidades
  update receptions set status = case when v_diff then 'editada' else 'confirmada' end,
         confirmed_by = auth.uid(), confirmed_at = v_ts, edit_reason = v_motivo where id = p_reception_id;
  for ri in select * from reception_items where reception_id = p_reception_id loop
    v_rec := null;
    select (e->>'quantity_received')::int into v_rec from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) e where (e->>'flavor_id')::uuid = ri.flavor_id limit 1;
    update reception_items set quantity_received = coalesce(v_rec, ri.quantity_sent) where id = ri.id;
  end loop;
  insert into envio_confirmaciones (id, reception_id, confirmado_en, hubo_diferencia, motivo) values (p_confirm_id, p_reception_id, v_ts, v_diff, v_motivo);

  if v_diff then
    v_det := coalesce(nullif(left(trim(p_detalle), 500), ''), (
      select string_agg(trim(f.name) || ': enviados ' || ri2.quantity_sent || ', llegaron ' || ri2.quantity_received, ' · ' order by f.name)
      from reception_items ri2 join flavors f on f.id = ri2.flavor_id
      where ri2.reception_id = p_reception_id and ri2.quantity_received <> ri2.quantity_sent));
    insert into alertas (tipo, titulo, detalle, para_roles, ruta)
    values ('diferencia_envio', 'Diferencia en un envío', v_det || ' · Motivo: ' || v_motivo, array['admin'], '/envios?ver=historial');
  end if;
  return p_reception_id;
end $$;

-- 8) Hacer un pedido (Gacha y admin). p_creada = hora real en el celular.
create or replace function crear_pedido(p_client_id uuid, p_items jsonb, p_creada timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; agg record; v_name text;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(),'admin') or has_role(auth.uid(),'seller')) then raise exception 'Sin permiso para hacer pedidos'; end if;
  perform pg_advisory_xact_lock(hashtext('pedido:' || p_client_id::text));
  select pedido_id into v_id from pedidos_cliente where client_id = p_client_id;
  if found then return v_id; end if;
  if jsonb_array_length(coalesce(p_items,'[]'::jsonb)) = 0 then raise exception 'El pedido no tiene sabores'; end if;
  for agg in select (x->>'flavor_id')::uuid as fid, sum((x->>'cantidad')::int)::int as q from jsonb_array_elements(p_items) x group by 1 loop
    if agg.q <= 0 then raise exception 'Cantidad inválida'; end if;
    v_name := null;
    select name into v_name from flavors where id = agg.fid and coalesce(active, false);
    if v_name is null then raise exception 'Ese sabor ya no se pide'; end if;
  end loop;
  insert into pedidos (estado, pedido_por, creado_en) values ('pedido', auth.uid(), least(coalesce(p_creada, now()), now())) returning id into v_id;
  insert into pedido_items (pedido_id, flavor_id, cantidad)
    select v_id, (x->>'flavor_id')::uuid, sum((x->>'cantidad')::int)::int from jsonb_array_elements(p_items) x group by 2;
  insert into pedidos_cliente (client_id, pedido_id) values (p_client_id, v_id);
  return v_id;
end $$;

-- 9) Despachar un pedido (Principal y admin): crea el envío normal que Gacha confirma y enlaza pedidos.reception_id.
--    Se puede enviar menos de lo pedido (nunca más); si sale incompleto se avisa a Gacha y al admin.
create or replace function despachar_pedido(p_client_id uuid, p_pedido_id uuid, p_items jsonb, p_detalle text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; pd pedidos; agg record; v_pedido int; v_falta text;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(),'admin') or has_role(auth.uid(),'production')) then raise exception 'Sin permiso para despachar pedidos'; end if;
  perform pg_advisory_xact_lock(hashtext('envio:' || p_client_id::text));
  select reception_id into v_id from envios_cliente where client_id = p_client_id;
  if found then return v_id; end if;
  select * into pd from pedidos where id = p_pedido_id for update;
  if pd.id is null then raise exception 'Pedido no encontrado'; end if;
  if pd.estado <> 'pedido' then raise exception 'Este pedido ya se despachó o se canceló'; end if;

  for agg in select (x->>'flavor_id')::uuid as fid, sum((x->>'quantity')::int)::int as q from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) x group by 1 loop
    select sum(cantidad) into v_pedido from pedido_items where pedido_id = p_pedido_id and flavor_id = agg.fid;
    if v_pedido is null then raise exception 'Ese sabor no está en el pedido'; end if;
    if agg.q > v_pedido then raise exception 'No puedes enviar más de lo que pidieron'; end if;
  end loop;

  v_id := _crear_recepcion(p_items);
  update pedidos set estado = 'despachado', despachado_en = now(), reception_id = v_id where id = p_pedido_id;
  insert into envios_cliente (client_id, reception_id) values (p_client_id, v_id);

  select string_agg(trim(f.name) || ': pediste ' || pi.cantidad || ', salen ' || coalesce(s.q, 0), ' · ' order by f.name) into v_falta
  from pedido_items pi join flavors f on f.id = pi.flavor_id
  left join (select flavor_id, sum(quantity_sent) q from reception_items where reception_id = v_id group by 1) s on s.flavor_id = pi.flavor_id
  where pi.pedido_id = p_pedido_id and coalesce(s.q, 0) < pi.cantidad;
  if v_falta is not null then
    insert into alertas (tipo, titulo, detalle, para_roles, ruta)
    values ('pedido_parcial', 'Tu pedido salió incompleto', coalesce(nullif(left(trim(p_detalle), 500), ''), v_falta), array['seller','admin'], '/envios');
  end if;
  return v_id;
end $$;

revoke all on function _crear_recepcion(jsonb) from public, anon, authenticated;
revoke all on function crear_envio(uuid, jsonb) from public, anon;
revoke all on function confirmar_envio(uuid, uuid, jsonb, text, timestamptz, text) from public, anon;
revoke all on function crear_pedido(uuid, jsonb, timestamptz) from public, anon;
revoke all on function despachar_pedido(uuid, uuid, jsonb, text) from public, anon;
grant execute on function crear_envio(uuid, jsonb) to authenticated;
grant execute on function confirmar_envio(uuid, uuid, jsonb, text, timestamptz, text) to authenticated;
grant execute on function crear_pedido(uuid, jsonb, timestamptz) to authenticated;
grant execute on function despachar_pedido(uuid, uuid, jsonb, text) to authenticated;
