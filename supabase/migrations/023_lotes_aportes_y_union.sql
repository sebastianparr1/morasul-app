-- 023: un solo lote por mezcla. Solo se AGREGA (tablas y funciones nuevas); no se borra ni renombra nada.
--  * lote_aportes: cuántas unidades sumó cada registro de producción a cada lote (cada aporte conserva su fila en production_log,
--    así el trigger de stock sigue igual). lotes.cantidad = suma de los aportes.
--  * lote_uniones: historial de cada unión (qué lotes se juntaron, con qué códigos, fechas y cantidades).
--  * agregar_a_lote(), unir_lotes(), deshacer_aporte(): todo por funciones SECURITY DEFINER, sin escritura directa desde el navegador.
--  * crear_tanda, actualizar_lote y eliminar_lote se REEMPLAZAN (mismas firmas) para respetar los aportes.
-- Reversión: docs/15-revertir-lotes.md

-- ---------- Tablas ----------
create table if not exists public.lote_aportes (
  id uuid primary key default gen_random_uuid(),
  lote_id uuid not null references public.lotes(id),
  production_log_id uuid references public.production_log(id) on delete set null,
  cantidad integer not null check (cantidad > 0),
  fecha date not null,
  client_id uuid unique,
  created_by uuid,
  created_at timestamptz not null default now(),
  desde_lote text
);
create unique index if not exists lote_aportes_pl_uk on public.lote_aportes (production_log_id) where production_log_id is not null;
create index if not exists lote_aportes_lote_idx on public.lote_aportes (lote_id, created_at);

create table if not exists public.lote_uniones (
  id uuid primary key,
  destino_id uuid not null,
  flavor_id uuid not null,
  destino_codigo_antes text not null, destino_codigo_despues text not null,
  fecha_antes date not null, fecha_despues date not null,
  vence_antes date not null, vence_despues date not null,
  cantidad_antes integer not null, cantidad_despues integer not null,
  origenes jsonb not null,
  resultado jsonb,
  por uuid, cuando timestamptz not null default now()
);

alter table public.lote_aportes enable row level security;
alter table public.lote_uniones enable row level security;
drop policy if exists lote_aportes_read on public.lote_aportes;
create policy lote_aportes_read on public.lote_aportes for select to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role) or has_role(auth.uid(), 'seller'::app_role));
drop policy if exists lote_uniones_read on public.lote_uniones;
create policy lote_uniones_read on public.lote_uniones for select to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role) or has_role(auth.uid(), 'seller'::app_role));
revoke all on public.lote_aportes, public.lote_uniones from anon, authenticated;
grant select on public.lote_aportes, public.lote_uniones to authenticated;

-- Los 121 lotes de hoy: cada uno tiene UN aporte (su registro de producción)
insert into public.lote_aportes (lote_id, production_log_id, cantidad, fecha, created_by, created_at)
select l.id, l.production_log_id, l.cantidad, l.fecha_fabricacion, l.created_by, l.created_at
from public.lotes l
where not exists (select 1 from public.lote_aportes a where a.lote_id = l.id);

-- ---------- Ayuda interna: ¿hubo movimientos del sabor después de un registro? ----------
create or replace function public._motivos_no_borrar(p_flavor uuid, p_desde timestamptz, p_codigo text, p_lote uuid) returns text[]
language plpgsql stable security definer set search_path = public as $fn$
declare v_m text[] := '{}'; n int;
begin
  select count(*) into n from sales_log where flavor_id = p_flavor and sede = 'principal' and created_at >= p_desde;
  if n > 0 then v_m := v_m || (n || (case when n = 1 then ' venta' else ' ventas' end))::text; end if;
  select count(*) into n from reception_items ri join receptions r on r.id = ri.reception_id where ri.flavor_id = p_flavor and r.created_at >= p_desde;
  if n > 0 then v_m := v_m || (n || (case when n = 1 then ' envío a Gacha' else ' envíos a Gacha' end))::text; end if;
  select count(*) into n from inventory_adjustments
    where flavor_id = p_flavor and sede = 'principal' and created_at >= p_desde
      and not starts_with(coalesce(reason, ''), 'Retiro lote ' || p_codigo || ': ');
  if n > 0 then v_m := v_m || (n || (case when n = 1 then ' ajuste o conteo' else ' ajustes o conteos' end))::text; end if;
  if exists (select 1 from conteo_items where lote_mas_viejo_id = p_lote) then v_m := v_m || 'un conteo que lo usa'::text; end if;
  return v_m;
end $fn$;
revoke all on function public._motivos_no_borrar(uuid, timestamptz, text, uuid) from public, anon, authenticated;

-- ---------- crear_tanda: igual que antes, y además registra el primer aporte ----------
create or replace function public.crear_tanda(p_client_id uuid, p_flavor_id uuid, p_cantidad integer, p_observaciones text default null) returns lotes
language plpgsql security definer set search_path = public as $fn$
declare f flavors; v_hoy date := (now() at time zone 'America/Bogota')::date; v_n int; v_venc date;
        v_cod text; v_pl uuid; v_lote lotes; v_prev uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(),'admin') or has_role(auth.uid(),'production')) then
    raise exception 'Sin permiso para registrar producción';
  end if;
  perform pg_advisory_xact_lock(hashtext('tanda:' || p_client_id::text));
  select lote_id into v_prev from lotes_cliente where client_id = p_client_id;
  if not found then select lote_id into v_prev from lote_aportes where client_id = p_client_id; end if; -- el lote pudo unirse a otro: el aporte lo sigue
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

  insert into lote_aportes (lote_id, production_log_id, cantidad, fecha, client_id, created_by)
  values (v_lote.id, v_pl, p_cantidad, v_hoy, p_client_id, auth.uid());
  insert into lotes_cliente (client_id, lote_id) values (p_client_id, v_lote.id);
  return v_lote;
end $fn$;

-- ---------- agregar_a_lote: suma la producción de hoy a un lote existente (misma mezcla) ----------
create or replace function public.agregar_a_lote(p_client_id uuid, p_lote_id uuid, p_cantidad integer) returns lotes
language plpgsql security definer set search_path = public as $fn$
declare l lotes; f flavors; v_hoy date := (now() at time zone 'America/Bogota')::date; v_pl uuid; v_prev uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(),'admin') or has_role(auth.uid(),'production')) then
    raise exception 'Sin permiso para registrar producción';
  end if;
  perform pg_advisory_xact_lock(hashtext('tanda:' || p_client_id::text));
  select lote_id into v_prev from lote_aportes where client_id = p_client_id;
  if found then select * into l from lotes where id = v_prev; return l; end if;

  if p_cantidad is null or p_cantidad <= 0 then raise exception 'Cantidad inválida'; end if;
  select * into l from lotes where id = p_lote_id for update;
  if l.id is null then raise exception 'Ese lote ya no existe (puede que se haya unido o eliminado). Registra la producción de nuevo'; end if;
  if l.estado <> 'activo' then raise exception 'El lote % está retirado: no se le puede sumar producción', l.codigo; end if;
  if l.fecha_fabricacion < v_hoy - 14 then raise exception 'Solo se puede sumar a lotes de los últimos 14 días; el lote % es del %', l.codigo, to_char(l.fecha_fabricacion, 'DD/MM/YYYY'); end if;
  select * into f from flavors where id = l.flavor_id;
  if not coalesce(f.active, false) then raise exception 'El sabor % ya no se produce', trim(f.name); end if;

  insert into production_log (date, flavor_id, type, quantity, observation, created_by)
  values (v_hoy, l.flavor_id, case when f.tipo = 'crema' then 'helado_crema' else 'paleta_agua' end,
          p_cantidad, 'Lote ' || l.codigo, auth.uid())
  returning id into v_pl;
  insert into lote_aportes (lote_id, production_log_id, cantidad, fecha, client_id, created_by)
  values (l.id, v_pl, p_cantidad, v_hoy, p_client_id, auth.uid());
  update lotes set cantidad = cantidad + p_cantidad, updated_at = now() where id = l.id returning * into l;
  return l;
end $fn$;

-- ---------- unir_lotes: junta lotes activos del mismo sabor en un destino ----------
create or replace function public.unir_lotes(p_union_id uuid, p_destino uuid, p_origenes uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  d lotes; o lotes; v_orig uuid[]; v_ids uuid[]; v_n int; v_fecha date; v_venc date; v_cod text; v_cant int; v_obs text;
  v_snap jsonb; v_res jsonb; v_prev jsonb; v_num text;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(),'admin') or has_role(auth.uid(),'production')) then raise exception 'Sin permiso para unir lotes'; end if;
  perform pg_advisory_xact_lock(hashtext('union:' || p_union_id::text));
  select resultado into v_prev from lote_uniones where id = p_union_id;
  if found then return v_prev; end if;

  select coalesce(array_agg(distinct x), '{}') into v_orig from unnest(coalesce(p_origenes, '{}')) x;
  if array_length(v_orig, 1) is null then raise exception 'Elige al menos un lote para unir al destino'; end if;
  if p_destino = any(v_orig) then raise exception 'El lote destino no puede estar entre los lotes que se unen'; end if;
  v_ids := array[p_destino] || v_orig;
  perform 1 from lotes where id = any(v_ids) order by id for update;
  select count(*) into v_n from lotes where id = any(v_ids);
  if v_n <> array_length(v_ids, 1) then raise exception 'Algún lote ya no existe (puede que ya se haya unido o eliminado). Actualiza la lista'; end if;
  if (select count(distinct flavor_id) from lotes where id = any(v_ids)) <> 1 then raise exception 'Solo se pueden unir lotes del mismo sabor'; end if;
  if exists (select 1 from lotes where id = any(v_ids) and estado <> 'activo') then raise exception 'Solo se pueden unir lotes activos (alguno está retirado)'; end if;

  select * into d from lotes where id = p_destino;
  -- lotes creados antes de los aportes: su aporte se reconstruye desde su registro
  insert into lote_aportes (lote_id, production_log_id, cantidad, fecha, created_by, created_at)
  select l.id, l.production_log_id, l.cantidad, l.fecha_fabricacion, l.created_by, l.created_at
  from lotes l where l.id = any(v_ids) and not exists (select 1 from lote_aportes a where a.lote_id = l.id);

  select min(fecha_fabricacion), sum(cantidad) into v_fecha, v_cant from lotes where id = any(v_ids);
  v_venc := (v_fecha + make_interval(months => d.vida_util_meses))::date;
  v_num := substring(d.codigo from '^L([0-9]+) V ');
  v_cod := case when v_num is not null then texto_lote(v_num::int, v_venc) else d.codigo end;

  select jsonb_agg(jsonb_build_object(
      'lote', to_jsonb(l),
      'aportes', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at) from lote_aportes a where a.lote_id = l.id), '[]'::jsonb),
      'despachos', coalesce((select jsonb_agg(to_jsonb(x)) from lote_despachos x where x.lote_id = l.id), '[]'::jsonb),
      'insumos', coalesce((select jsonb_agg(to_jsonb(i)) from lote_insumos i where i.lote_id = l.id), '[]'::jsonb)) order by l.codigo)
    into v_snap from lotes l where l.id = any(v_orig);

  select concat_ws(E'\n', nullif(trim(d.observaciones), ''),
      (select string_agg(l.codigo || ': ' || trim(l.observaciones), E'\n' order by l.codigo) from lotes l where l.id = any(v_orig) and nullif(trim(l.observaciones), '') is not null))
    into v_obs;

  -- se mueve todo lo que apuntaba a los lotes de origen y luego se borran (nada se pierde: queda en lote_uniones)
  update lote_aportes a set lote_id = p_destino, desde_lote = coalesce(a.desde_lote, l.codigo) from lotes l where a.lote_id = l.id and l.id = any(v_orig);
  update lote_despachos set lote_id = p_destino where lote_id = any(v_orig);
  update lote_insumos set lote_id = p_destino where lote_id = any(v_orig);
  -- lotes_cliente solo admite una fila por lote: la llave de reintento de cada origen pasa a su aporte (que sí se mueve al destino)
  update lote_aportes a set client_id = lc.client_id from lotes_cliente lc, lotes l
    where lc.lote_id = any(v_orig) and l.id = lc.lote_id and a.lote_id = p_destino and a.production_log_id = l.production_log_id and a.client_id is null;
  delete from lotes_cliente where lote_id = any(v_orig);
  update conteo_items set lote_mas_viejo_id = p_destino where lote_mas_viejo_id = any(v_orig);
  delete from lotes where id = any(v_orig);

  update lotes set cantidad = v_cant, fecha_fabricacion = v_fecha, fecha_vencimiento = v_venc, codigo = v_cod,
      observaciones = nullif(v_obs, ''), updated_at = now()
    where id = p_destino returning * into o;

  v_res := jsonb_build_object('union_id', p_union_id, 'destino_id', p_destino, 'codigo', o.codigo, 'cantidad', o.cantidad,
                              'fecha_fabricacion', o.fecha_fabricacion, 'fecha_vencimiento', o.fecha_vencimiento, 'unidos', jsonb_array_length(v_snap));
  insert into lote_uniones (id, destino_id, flavor_id, destino_codigo_antes, destino_codigo_despues, fecha_antes, fecha_despues, vence_antes, vence_despues,
                            cantidad_antes, cantidad_despues, origenes, resultado, por)
  values (p_union_id, p_destino, d.flavor_id, d.codigo, o.codigo, d.fecha_fabricacion, o.fecha_fabricacion, d.fecha_vencimiento, o.fecha_vencimiento,
          d.cantidad, o.cantidad, v_snap, v_res, auth.uid());
  return v_res;
end $fn$;

-- ---------- deshacer_aporte: quita el ÚLTIMO aporte de un lote con varios (misma regla de 24 h que eliminar) ----------
create or replace function public.deshacer_aporte(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  l lotes; a lote_aportes; v_n int; v_mot text[]; v_antes int; v_despues int; v_desp int; v_sabor text;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(), 'admin') or has_role(auth.uid(), 'production')) then raise exception 'Sin permiso para deshacer producción'; end if;
  perform pg_advisory_xact_lock(hashtext('eliminar_lote:' || p_id::text));
  select * into l from lotes where id = p_id for update;
  if l.id is null then raise exception 'Lote no encontrado (puede que ya se haya unido o eliminado)'; end if;
  select count(*) into v_n from lote_aportes where lote_id = p_id;
  if v_n <= 1 then raise exception 'Este lote tiene un solo aporte: usa "Eliminar lote"'; end if;
  select * into a from lote_aportes where lote_id = p_id order by created_at desc, id desc limit 1;
  if a.desde_lote is not null then raise exception 'El último aporte viene de una unión (%): ya no se puede deshacer. El admin puede retirar helados del lote', a.desde_lote; end if;
  if a.production_log_id is null then raise exception 'Ese aporte no tiene registro de producción: no se puede deshacer'; end if;
  if not has_role(auth.uid(), 'admin') and a.created_by is distinct from auth.uid() then
    raise exception 'Solo puedes deshacer los aportes que registraste tú';
  end if;
  if now() - a.created_at > interval '24 hours' then
    raise exception 'Pasaron más de 24 horas desde que se registró ese aporte: ya no se puede deshacer. El admin puede retirar helados del lote (queda anotado con motivo)';
  end if;
  select coalesce(sum(cantidad), 0) into v_desp from lote_despachos where lote_id = p_id;
  if v_desp > l.cantidad - a.cantidad then raise exception 'El lote ya tuvo despachos (%): no se puede deshacer el aporte', v_desp; end if;
  select trim(name) into v_sabor from flavors where id = l.flavor_id;
  v_mot := _motivos_no_borrar(l.flavor_id, a.created_at, l.codigo, l.id);
  if array_length(v_mot, 1) > 0 then
    raise exception 'No se puede deshacer el aporte de % al lote %: desde que se registró ya hubo % de % en Principal. Para no descuadrar el stock, el admin debe retirar helados del lote (queda anotado con motivo)',
      a.cantidad, l.codigo, array_to_string(v_mot, ', '), coalesce(v_sabor, 'ese sabor');
  end if;

  select coalesce((select quantity_calculated from stock_calculated where flavor_id = l.flavor_id and sede = 'principal'), 0) into v_antes;
  delete from lote_aportes where id = a.id;
  delete from production_log where id = a.production_log_id;
  update lotes set cantidad = cantidad - a.cantidad, updated_at = now() where id = l.id;
  select coalesce((select quantity_calculated from stock_calculated where flavor_id = l.flavor_id and sede = 'principal'), 0) into v_despues;
  insert into stock (flavor_id, sede, quantity, updated_at) values (l.flavor_id, 'principal', v_despues, now())
    on conflict (flavor_id, sede) do update set quantity = excluded.quantity, updated_at = now();
  return jsonb_build_object('ok', true, 'codigo', l.codigo, 'sabor', v_sabor, 'quitados', v_antes - v_despues, 'cantidad_lote', l.cantidad - a.cantidad, 'stock_ahora', v_despues);
end $fn$;

-- ---------- eliminar_lote: igual que antes, pero un lote con varios aportes se deshace aporte por aporte ----------
create or replace function public.eliminar_lote(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  l lotes; v_sabor text; v_antes int; v_despues int; v_motivos text[] := '{}'; v_seq bigint; v_pls uuid[]; v_n int;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(), 'admin') or has_role(auth.uid(), 'production')) then raise exception 'Sin permiso para eliminar lotes'; end if;
  perform pg_advisory_xact_lock(hashtext('eliminar_lote:' || p_id::text));
  select * into l from lotes where id = p_id for update;
  if l.id is null then raise exception 'Lote no encontrado (puede que ya se haya eliminado)'; end if;
  select count(*) into v_n from lote_aportes where lote_id = p_id;
  if v_n > 1 then raise exception 'El lote % tiene % aportes: no se elimina entero. Deshaz el último aporte (o el admin puede retirarlo)', l.codigo, v_n; end if;
  if not has_role(auth.uid(), 'admin') and l.created_by is distinct from auth.uid() then
    raise exception 'Solo puedes eliminar los lotes que registraste tú';
  end if;
  if now() - l.created_at > interval '24 hours' then
    raise exception 'Pasaron más de 24 horas desde que se registró el lote %: ya no se puede eliminar. El admin puede retirarlo (queda anotado con motivo)', l.codigo;
  end if;
  select trim(name) into v_sabor from flavors where id = l.flavor_id;

  if exists (select 1 from lote_despachos where lote_id = p_id) then v_motivos := v_motivos || 'despachos de este lote'::text; end if;
  v_motivos := v_motivos || _motivos_no_borrar(l.flavor_id, l.created_at, l.codigo, l.id);
  if array_length(v_motivos, 1) > 0 then
    raise exception 'No se puede eliminar el lote %: desde que se registró ya hubo % de % en Principal. Para no descuadrar el stock, el admin debe retirarlo (queda anotado con motivo)',
      l.codigo, array_to_string(v_motivos, ', '), coalesce(v_sabor, 'ese sabor');
  end if;

  select coalesce((select quantity_calculated from stock_calculated where flavor_id = l.flavor_id and sede = 'principal'), 0) into v_antes;
  select coalesce(array_agg(production_log_id) filter (where production_log_id is not null), '{}') into v_pls from lote_aportes where lote_id = p_id;

  delete from lote_insumos where lote_id = p_id;
  delete from lotes_cliente where lote_id = p_id;
  delete from lote_aportes where lote_id = p_id;
  delete from inventory_adjustments
    where flavor_id = l.flavor_id and sede = 'principal'
      and starts_with(coalesce(reason, ''), 'Retiro lote ' || l.codigo || ': ');
  delete from lotes where id = p_id;
  if l.production_log_id is not null then delete from production_log where id = l.production_log_id; end if;
  delete from production_log where id = any(v_pls);

  select coalesce((select quantity_calculated from stock_calculated where flavor_id = l.flavor_id and sede = 'principal'), 0) into v_despues;
  insert into stock (flavor_id, sede, quantity, updated_at) values (l.flavor_id, 'principal', v_despues, now())
    on conflict (flavor_id, sede) do update set quantity = excluded.quantity, updated_at = now();

  if l.codigo ~ '^L[0-9]+ V ' and l.tanda is not null then
    select last_value into v_seq from public.lote_numero_seq;
    if v_seq = l.tanda and not exists (select 1 from lotes where codigo ~ '^L[0-9]+ V ' and tanda > l.tanda) then
      perform setval('public.lote_numero_seq', greatest(l.tanda - 1, 1), l.tanda - 1 >= 1);
    end if;
  end if;

  return jsonb_build_object('ok', true, 'codigo', l.codigo, 'sabor', v_sabor, 'estaba_retirado', l.estado = 'retirado', 'quitados', v_antes - v_despues, 'stock_ahora', v_despues);
end $fn$;

-- ---------- actualizar_lote (admin cambia la cantidad): con varios aportes, la diferencia se aplica al último ----------
create or replace function public.actualizar_lote(p_id uuid, p_cantidad integer, p_observaciones text) returns lotes
language plpgsql security definer set search_path = public as $fn$
declare l public.lotes; v_desp int; v_n int; a lote_aportes; v_delta int;
begin
  select * into l from lotes where id = p_id for update;
  if l.id is null then raise exception 'Lote no encontrado'; end if;
  if has_role(auth.uid(),'admin') then
    if p_cantidad is null or p_cantidad <= 0 then raise exception 'Cantidad inválida'; end if;
    select coalesce(sum(cantidad),0) into v_desp from lote_despachos where lote_id = p_id;
    if p_cantidad < v_desp then raise exception 'La cantidad no puede ser menor a lo despachado (%)', v_desp; end if;
    select count(*) into v_n from lote_aportes where lote_id = p_id;
    v_delta := p_cantidad - l.cantidad;
    if v_n > 1 and v_delta <> 0 then
      select * into a from lote_aportes where lote_id = p_id order by created_at desc, id desc limit 1;
      if a.cantidad + v_delta <= 0 or a.production_log_id is null then
        raise exception 'El lote tiene % aportes y el último es de %: no alcanza para bajar tanto. Deshaz aportes o retira helados', v_n, a.cantidad;
      end if;
      update lote_aportes set cantidad = cantidad + v_delta where id = a.id;
      update production_log set quantity = quantity + v_delta where id = a.production_log_id;
    elsif v_n = 1 and v_delta <> 0 then
      update lote_aportes set cantidad = p_cantidad where lote_id = p_id;
      if l.production_log_id is not null then update production_log set quantity = p_cantidad where id = l.production_log_id; end if;
    elsif v_n = 0 and l.production_log_id is not null and v_delta <> 0 then
      update production_log set quantity = p_cantidad where id = l.production_log_id;
    end if;
    update lotes set cantidad = p_cantidad, observaciones = NULLIF(trim(p_observaciones),''), updated_at = now()
      where id = p_id returning * into l;
  elsif can_edit_lote_detalle(p_id) then
    update lotes set observaciones = NULLIF(trim(p_observaciones),''), updated_at = now()
      where id = p_id returning * into l;
  else
    raise exception 'Sin permiso para editar este lote';
  end if;
  return l;
end $fn$;

revoke all on function public.agregar_a_lote(uuid, uuid, integer) from public, anon;
grant execute on function public.agregar_a_lote(uuid, uuid, integer) to authenticated;
revoke all on function public.unir_lotes(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.unir_lotes(uuid, uuid, uuid[]) to authenticated;
revoke all on function public.deshacer_aporte(uuid) from public, anon;
grant execute on function public.deshacer_aporte(uuid) to authenticated;
