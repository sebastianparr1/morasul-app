-- Morasul Cream: migración 004 (Fase 4, Producción y lotes). SOLO AGREGA. No toca crear_lote ni los lotes existentes.
-- Cada tanda crea un lote con el código nuevo "L001 V 20 FEB 2027" (consecutivo con lote_numero_seq de la 001).
-- Los lotes anteriores conservan su código. Los sabores inactivos (p. ej. "Mora mini") no se pueden producir.

-- Relación UUID del celular -> lote (si el envío se repite, no se crea otro lote ni se gasta otro número)
create table if not exists lotes_cliente (
  client_id uuid primary key,
  lote_id uuid not null unique references lotes(id),
  creado_por uuid default auth.uid() references auth.users(id),
  creado_en timestamptz not null default now()
);
alter table lotes_cliente enable row level security;

-- Número que tendrá el próximo lote (solo para mostrar la vista previa; el definitivo lo asigna crear_tanda)
create or replace function proximo_numero_lote() returns integer
language sql stable security definer set search_path = public as $$
  select (case when is_called then last_value + 1 else last_value end)::int from lote_numero_seq
$$;

create or replace function texto_lote(p_n integer, p_vence date) returns text
language sql immutable set search_path = public as $$
  select 'L' || (case when p_n < 1000 then lpad(p_n::text, 3, '0') else p_n::text end) || ' V ' ||
    to_char(p_vence, 'DD') || ' ' ||
    (array['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'])[extract(month from p_vence)::int] ||
    ' ' || to_char(p_vence, 'YYYY')
$$;

create or replace function crear_tanda(p_client_id uuid, p_flavor_id uuid, p_cantidad integer, p_observaciones text default null)
returns lotes
language plpgsql security definer set search_path = public as $$
declare f flavors; v_hoy date := (now() at time zone 'America/Bogota')::date; v_n int; v_venc date;
        v_cod text; v_pl uuid; v_lote lotes; v_prev uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(),'admin') or has_role(auth.uid(),'production')) then
    raise exception 'Sin permiso para registrar producción';
  end if;
  perform pg_advisory_xact_lock(hashtext('tanda:' || p_client_id::text));
  select lote_id into v_prev from lotes_cliente where client_id = p_client_id;
  if found then select * into v_lote from lotes where id = v_prev; return v_lote; end if;

  if p_cantidad is null or p_cantidad <= 0 then raise exception 'Cantidad inválida'; end if;
  select * into f from flavors where id = p_flavor_id;
  if f.id is null then raise exception 'Sabor no encontrado'; end if;
  if not coalesce(f.active, false) then raise exception 'El sabor % ya no se produce', trim(f.name); end if;
  if f.vida_util_meses is null then raise exception 'El sabor % no tiene vida útil configurada', trim(f.name); end if;

  v_venc := (v_hoy + make_interval(months => f.vida_util_meses))::date;
  v_n := nextval('lote_numero_seq');
  v_cod := texto_lote(v_n, v_venc);

  insert into production_log (date, flavor_id, type, quantity, observation, created_by)
  values (v_hoy, p_flavor_id, case when f.tipo = 'crema' then 'helado_crema' else 'paleta_agua' end,
          p_cantidad, 'Lote ' || v_cod, auth.uid())
  returning id into v_pl;

  insert into lotes (codigo, flavor_id, fecha_fabricacion, tanda, cantidad, vida_util_meses, fecha_vencimiento,
                     responsable_id, observaciones, production_log_id, created_by)
  values (v_cod, p_flavor_id, v_hoy, v_n, p_cantidad, f.vida_util_meses, v_venc,
          auth.uid(), nullif(trim(p_observaciones), ''), v_pl, auth.uid())
  returning * into v_lote;

  insert into lotes_cliente (client_id, lote_id) values (p_client_id, v_lote.id);
  return v_lote;
end $$;

revoke all on function proximo_numero_lote() from public, anon;
revoke all on function texto_lote(integer, date) from public, anon;
revoke all on function crear_tanda(uuid, uuid, integer, text) from public, anon;
grant execute on function proximo_numero_lote() to authenticated;
grant execute on function texto_lote(integer, date) to authenticated;
grant execute on function crear_tanda(uuid, uuid, integer, text) to authenticated;
