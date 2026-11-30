-- Base de caja editable en cada recaudo. Solo AGREGA una función; no toca tablas, columnas ni triggers.
-- recaudos.base ya existía (NOT NULL): ahora guarda la base que el admin dejó ESA vez. La base sugerida
-- (configuracion.base_caja_<sede>) se puede cambiar cuando se quiera sin afectar los recaudos anteriores.
create or replace function registrar_recaudo_con_base(p_id uuid, p_sede text, p_hasta timestamptz, p_recogido integer, p_base integer, p_nota text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c jsonb; v_desde timestamptz; v_hasta timestamptz; v_base int;
begin
  if auth.uid() is null or not has_role(auth.uid(),'admin') then raise exception 'Solo el admin puede registrar el recaudo'; end if;
  if p_recogido is null or p_recogido < 0 then raise exception 'El monto recogido no puede ser negativo'; end if;
  if p_base is not null and (p_base < 0 or p_base > 10000000) then raise exception 'La base de caja no es válida'; end if;
  perform pg_advisory_xact_lock(hashtext('recaudo:' || p_sede));
  if exists (select 1 from recaudos where id = p_id) then return p_id; end if;
  c := recaudo_calculo(p_sede, p_hasta);
  v_desde := (c->>'desde')::timestamptz; v_hasta := (c->>'hasta')::timestamptz;
  if v_hasta <= v_desde then raise exception 'No hay nada nuevo por recoger desde el último recaudo'; end if;
  v_base := coalesce(p_base, (c->>'base')::int);   -- sin base explícita: la sugerida de configuración
  insert into recaudos (id, sede, desde, hasta, esperado, recogido, base, nota, recogido_por)
  values (p_id, p_sede, v_desde, v_hasta, (c->>'esperado')::int, p_recogido, v_base, nullif(trim(coalesce(p_nota, '')), ''), auth.uid());
  return p_id;
end $$;
revoke all on function registrar_recaudo_con_base(uuid, text, timestamptz, integer, integer, text) from public, anon;
grant execute on function registrar_recaudo_con_base(uuid, text, timestamptz, integer, integer, text) to authenticated;

-- La función anterior se queda (mismos argumentos) como envoltorio: una sola lógica, base = la sugerida.
create or replace function registrar_recaudo(p_id uuid, p_sede text, p_hasta timestamptz, p_recogido integer, p_nota text default null) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  return registrar_recaudo_con_base(p_id, p_sede, p_hasta, p_recogido, null, p_nota);
end $$;
