-- Morasul Cream: migración 008 (ajuste de la Fase 5: cuando Gacha no confirma un envío pendiente).
-- SOLO AGREGA: una tabla, dos funciones y una vista. No toca triggers, stock_calculated, stock_disponible ni receptions (solo usa un valor nuevo de status).
--
-- El admin tiene dos acciones sobre un envío 'pendiente'. Las dos exigen motivo, guardan quién y cuándo y aparecen en la Auditoría:
--  1) confirmar_envio_por_gacha: el admin indica lo recibido por sabor y el envío se cierra con las MISMAS reglas de diferencia
--     (stock_disponible: si llegan menos, el sobrante vuelve a Principal; si llegan más, el extra se descuenta de Principal).
--  2) devolver_envio: cancela el envío con el estado nuevo 'devuelta' (receptions.status no tiene restricción, es texto libre).
--     No se borra nada: el envío y sus líneas quedan. Como stock_calculated solo cuenta 'confirmada'/'editada' y stock_disponible solo
--     resta 'pendiente', los helados quedan otra vez en el stock disponible de Principal y Gacha no recibe nada.
-- En ambos casos el envío deja de estar pendiente, así que la alerta "Envío por confirmar" y el bloqueo de Gacha se levantan.
-- Solo el admin. Si Gacha tenía una confirmación en cola sin enviar, confirmar_envio la ignora (el envío ya no está pendiente).

create table if not exists envio_acciones (
  id uuid primary key,                         -- UUID generado en el celular (reenviar no duplica)
  reception_id uuid not null unique references receptions(id),
  tipo text not null check (tipo in ('confirmado_por_admin', 'devuelto')),
  por uuid not null default auth.uid() references auth.users(id),
  cuando timestamptz not null,                 -- hora real de la acción
  motivo text not null check (length(trim(motivo)) > 0),
  hubo_diferencia boolean not null default false,
  registrado_en timestamptz not null default now()
);
alter table envio_acciones enable row level security;
create policy envio_acciones_admin on envio_acciones for select to authenticated using (has_role(auth.uid(),'admin'));

-- 1) Confirmar por Gacha
create or replace function confirmar_envio_por_gacha(
  p_accion_id uuid, p_reception_id uuid, p_items jsonb, p_motivo text,
  p_cuando timestamptz default now(), p_detalle text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare r receptions; ri reception_items; v_diff boolean := false; v_rec int; v_ts timestamptz; v_motivo text := trim(coalesce(p_motivo, ''));
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not has_role(auth.uid(),'admin') then raise exception 'Solo el admin puede confirmar un envío por Gacha'; end if;
  if v_motivo = '' then raise exception 'El motivo es obligatorio'; end if;
  perform pg_advisory_xact_lock(hashtext('confirmar:' || p_reception_id::text));
  if exists (select 1 from envio_acciones where id = p_accion_id) then return p_reception_id; end if;
  select * into r from receptions where id = p_reception_id for update;
  if r.id is null then raise exception 'Envío no encontrado'; end if;
  if r.status <> 'pendiente' then
    raise exception 'Este envío ya no está pendiente (%)', case r.status when 'devuelta' then 'ya fue devuelto a Principal' else 'ya fue confirmado' end;
  end if;

  v_ts := least(coalesce(p_cuando, now()), now());
  for ri in select * from reception_items where reception_id = p_reception_id loop
    v_rec := null;
    select (e->>'quantity_received')::int into v_rec from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) e where (e->>'flavor_id')::uuid = ri.flavor_id limit 1;
    v_rec := coalesce(v_rec, ri.quantity_sent);
    if v_rec < 0 then raise exception 'Cantidad recibida inválida'; end if;
    if v_rec <> ri.quantity_sent then v_diff := true; end if;
  end loop;

  -- Primero el estado (stock_calculated solo cuenta envíos confirmados), luego las cantidades recibidas
  update receptions set status = case when v_diff then 'editada' else 'confirmada' end,
         confirmed_by = auth.uid(), confirmed_at = v_ts, edit_reason = v_motivo where id = p_reception_id;
  for ri in select * from reception_items where reception_id = p_reception_id loop
    v_rec := null;
    select (e->>'quantity_received')::int into v_rec from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) e where (e->>'flavor_id')::uuid = ri.flavor_id limit 1;
    update reception_items set quantity_received = coalesce(v_rec, ri.quantity_sent) where id = ri.id;
  end loop;
  insert into envio_confirmaciones (id, reception_id, confirmado_en, hubo_diferencia, motivo) values (p_accion_id, p_reception_id, v_ts, v_diff, v_motivo);
  insert into envio_acciones (id, reception_id, tipo, cuando, motivo, hubo_diferencia) values (p_accion_id, p_reception_id, 'confirmado_por_admin', v_ts, v_motivo, v_diff);

  insert into alertas (tipo, titulo, detalle, para_roles, ruta)
  values ('envio_admin', 'El admin confirmó un envío por Gacha',
          coalesce(nullif(left(trim(p_detalle), 400), ''), case when v_diff then 'Llegó con diferencia.' else 'Llegó completo.' end) || ' · Motivo: ' || v_motivo,
          array['seller'], '/envios?ver=historial');
  return p_reception_id;
end $$;

-- 2) Devolver a Principal
create or replace function devolver_envio(
  p_accion_id uuid, p_reception_id uuid, p_motivo text, p_cuando timestamptz default now(), p_detalle text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare r receptions; v_ts timestamptz; v_motivo text := trim(coalesce(p_motivo, ''));
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not has_role(auth.uid(),'admin') then raise exception 'Solo el admin puede devolver un envío a Principal'; end if;
  if v_motivo = '' then raise exception 'El motivo es obligatorio'; end if;
  perform pg_advisory_xact_lock(hashtext('confirmar:' || p_reception_id::text));
  if exists (select 1 from envio_acciones where id = p_accion_id) then return p_reception_id; end if;
  select * into r from receptions where id = p_reception_id for update;
  if r.id is null then raise exception 'Envío no encontrado'; end if;
  if r.status <> 'pendiente' then
    raise exception 'Este envío ya no está pendiente (%)', case r.status when 'devuelta' then 'ya fue devuelto a Principal' else 'ya fue confirmado' end;
  end if;

  v_ts := least(coalesce(p_cuando, now()), now());
  update receptions set status = 'devuelta', edit_reason = v_motivo where id = p_reception_id;
  insert into envio_acciones (id, reception_id, tipo, cuando, motivo) values (p_accion_id, p_reception_id, 'devuelto', v_ts, v_motivo);

  insert into alertas (tipo, titulo, detalle, para_roles, ruta)
  values ('envio_admin', 'El admin devolvió un envío a Principal',
          coalesce(nullif(left(trim(p_detalle), 400), ''), 'Los helados volvieron a Principal.') || ' · Motivo: ' || v_motivo,
          array['seller'], '/envios?ver=historial');
  return p_reception_id;
end $$;

-- 3) Auditoría: una fila por acción del admin (quién, cuándo, por qué y qué había en el envío). Las diferencias de cantidad
--    de los envíos confirmados por el admin ya salen en auditoria_envios (estado 'editada'). La lee el informe quincenal.
create or replace view auditoria_envios_acciones with (security_invoker = true) as
select a.id, a.reception_id, r.date as fecha_envio, a.tipo, a.por, a.cuando, a.motivo, a.hubo_diferencia,
       (select jsonb_agg(jsonb_build_object('flavor_id', ri.flavor_id, 'enviado', ri.quantity_sent, 'recibido', ri.quantity_received) order by ri.flavor_id)
        from reception_items ri where ri.reception_id = a.reception_id) as lineas
from envio_acciones a join receptions r on r.id = a.reception_id;

revoke all on function confirmar_envio_por_gacha(uuid, uuid, jsonb, text, timestamptz, text) from public, anon;
revoke all on function devolver_envio(uuid, uuid, text, timestamptz, text) from public, anon;
grant execute on function confirmar_envio_por_gacha(uuid, uuid, jsonb, text, timestamptz, text) to authenticated;
grant execute on function devolver_envio(uuid, uuid, text, timestamptz, text) to authenticated;
