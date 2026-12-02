-- Eliminar un lote de verdad, SIN dejar rastro (distinto de "retirar", que sí queda anotado con motivo).
-- Reemplaza la función antigua eliminar_lote(uuid) (solo admin; nadie la usaba y fallaba con los lotes creados por crear_tanda por la llave de lotes_cliente).
-- No toca tablas, columnas, triggers ni vistas. Para revertir: docs/12-revertir-eliminar-lote.md
--
-- Reglas (decididas con Sebas, 2-dic-2026):
--  * Quién: admin (cualquier lote) y Producción (solo los lotes que registró ella misma). Todo por esta función: no hay política de borrado directo.
--  * Cuándo: hasta 24 horas después de lotes.created_at.
--  * Solo si NADIE ha tocado ese sabor en Principal desde que se registró el lote: ni ventas, ni envíos a Gacha (pendientes o confirmados),
--    ni ajustes/conteos, ni despachos del lote. (El stock es por sabor, no por lote: no se puede saber de cuál lote salió lo vendido.)
--  * Qué borra: el lote, su fila de production_log, sus lote_insumos, su lotes_cliente y, si estaba retirado, el ajuste de inventario de ese retiro.
--    No escribe NINGÚN registro de que existió. El stock se recalcula solo (stock_calculated es en vivo) y se refresca la caché de stock;
--    si el lote era el último número de lote, el contador vuelve atrás para no dejar un hueco.
drop function if exists public.eliminar_lote(uuid);

create or replace function public.eliminar_lote(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l lotes; v_sabor text; v_antes int; v_despues int; v_motivos text[] := '{}'; n int; v_seq bigint;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(), 'admin') or has_role(auth.uid(), 'production')) then raise exception 'Sin permiso para eliminar lotes'; end if;
  perform pg_advisory_xact_lock(hashtext('eliminar_lote:' || p_id::text));
  select * into l from lotes where id = p_id for update;
  if l.id is null then raise exception 'Lote no encontrado (puede que ya se haya eliminado)'; end if;
  if not has_role(auth.uid(), 'admin') and l.created_by is distinct from auth.uid() then
    raise exception 'Solo puedes eliminar los lotes que registraste tú';
  end if;
  if now() - l.created_at > interval '24 hours' then
    raise exception 'Pasaron más de 24 horas desde que se registró el lote %: ya no se puede eliminar. El admin puede retirarlo (queda anotado con motivo)', l.codigo;
  end if;
  select trim(name) into v_sabor from flavors where id = l.flavor_id;

  -- ¿Alguien movió ese sabor en Principal desde que se registró el lote?
  if exists (select 1 from lote_despachos where lote_id = p_id) then v_motivos := v_motivos || 'despachos de este lote'::text; end if;
  select count(*) into n from sales_log where flavor_id = l.flavor_id and sede = 'principal' and created_at >= l.created_at;
  if n > 0 then v_motivos := v_motivos || (n || (case when n = 1 then ' venta' else ' ventas' end))::text; end if;
  select count(*) into n from reception_items ri join receptions r on r.id = ri.reception_id where ri.flavor_id = l.flavor_id and r.created_at >= l.created_at;
  if n > 0 then v_motivos := v_motivos || (n || (case when n = 1 then ' envío a Gacha' else ' envíos a Gacha' end))::text; end if;
  select count(*) into n from inventory_adjustments
    where flavor_id = l.flavor_id and sede = 'principal' and created_at >= l.created_at
      and not starts_with(coalesce(reason, ''), 'Retiro lote ' || l.codigo || ': ');          -- el retiro de ESTE lote no cuenta
  if n > 0 then v_motivos := v_motivos || (n || (case when n = 1 then ' ajuste o conteo' else ' ajustes o conteos' end))::text; end if;
  if exists (select 1 from conteo_items where lote_mas_viejo_id = p_id) then v_motivos := v_motivos || 'un conteo que lo usa'::text; end if;
  if array_length(v_motivos, 1) > 0 then
    raise exception 'No se puede eliminar el lote %: desde que se registró ya hubo % de % en Principal. Para no descuadrar el stock, el admin debe retirarlo (queda anotado con motivo)',
      l.codigo, array_to_string(v_motivos, ', '), coalesce(v_sabor, 'ese sabor');
  end if;

  select coalesce((select quantity_calculated from stock_calculated where flavor_id = l.flavor_id and sede = 'principal'), 0) into v_antes;

  delete from lote_insumos where lote_id = p_id;
  delete from lotes_cliente where lote_id = p_id;
  delete from inventory_adjustments                                                             -- el ajuste del retiro de este lote, si lo hubo
    where flavor_id = l.flavor_id and sede = 'principal'
      and starts_with(coalesce(reason, ''), 'Retiro lote ' || l.codigo || ': ');
  delete from lotes where id = p_id;
  if l.production_log_id is not null then delete from production_log where id = l.production_log_id; end if;

  -- stock_calculated se recalcula solo; aquí se refresca la caché de la tabla stock (los triggers no cubren borrados)
  select coalesce((select quantity_calculated from stock_calculated where flavor_id = l.flavor_id and sede = 'principal'), 0) into v_despues;
  insert into stock (flavor_id, sede, quantity, updated_at) values (l.flavor_id, 'principal', v_despues, now())
    on conflict (flavor_id, sede) do update set quantity = excluded.quantity, updated_at = now();

  -- Si era el último número de lote nuevo, el contador vuelve atrás (sin hueco en la numeración)
  if l.codigo ~ '^L[0-9]+ V ' and l.tanda is not null then
    select last_value into v_seq from public.lote_numero_seq;
    if v_seq = l.tanda and not exists (select 1 from lotes where codigo ~ '^L[0-9]+ V ' and tanda > l.tanda) then
      perform setval('public.lote_numero_seq', greatest(l.tanda - 1, 1), l.tanda - 1 >= 1);
    end if;
  end if;

  return jsonb_build_object('ok', true, 'codigo', l.codigo, 'sabor', v_sabor, 'estaba_retirado', l.estado = 'retirado', 'quitados', v_antes - v_despues, 'stock_ahora', v_despues);
end $$;

revoke all on function public.eliminar_lote(uuid) from public, anon;
grant execute on function public.eliminar_lote(uuid) to authenticated;
