# Revertir la migración 023 (un lote por mezcla)

La 023 solo AGREGA: tablas `lote_aportes` y `lote_uniones`, y las funciones `agregar_a_lote`, `unir_lotes`, `deshacer_aporte`, `_motivos_no_borrar`. Además REEMPLAZA tres funciones (`crear_tanda`, `eliminar_lote`, `actualizar_lote`, mismas firmas). Para volver atrás se restauran las tres funciones originales y se quitan las nuevas.

**Importante antes de revertir:**
- Las tablas `lote_aportes` y `lote_uniones` **se dejan** (no se borra nada): `lote_uniones` guarda, en `origenes`, una copia completa de cada lote que se unió (por si hay que reconstruirlo) y `lote_aportes` dice cuánto sumó cada producción.
- Los lotes que ya se unieron **no vuelven solos**: la unión borra los lotes de origen. Si hiciera falta, se recrean desde `lote_uniones.origenes` (cada elemento trae `lote`, `aportes`, `despachos` e `insumos`).
- Si después de revertir un lote tiene varios aportes, `eliminar_lote` (versión original) lo borraría entero junto con su producción de `lotes.production_log_id`; los demás aportes quedarían en `production_log` sin lote. Por eso: **no se debe revertir mientras haya lotes con más de un aporte** salvo que se haya revisado a mano. Consulta:

```sql
select l.codigo, count(*) aportes from lotes l join lote_aportes a on a.lote_id = l.id group by l.codigo having count(*) > 1;
```

## SQL de reversión

```sql
-- 1) Funciones originales (antes de la 023)
CREATE OR REPLACE FUNCTION public.crear_tanda(p_client_id uuid, p_flavor_id uuid, p_cantidad integer, p_observaciones text DEFAULT NULL::text)
 RETURNS lotes
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.eliminar_lote(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  if exists (select 1 from lote_despachos where lote_id = p_id) then v_motivos := v_motivos || 'despachos de este lote'::text; end if;
  select count(*) into n from sales_log where flavor_id = l.flavor_id and sede = 'principal' and created_at >= l.created_at;
  if n > 0 then v_motivos := v_motivos || (n || (case when n = 1 then ' venta' else ' ventas' end))::text; end if;
  select count(*) into n from reception_items ri join receptions r on r.id = ri.reception_id where ri.flavor_id = l.flavor_id and r.created_at >= l.created_at;
  if n > 0 then v_motivos := v_motivos || (n || (case when n = 1 then ' envío a Gacha' else ' envíos a Gacha' end))::text; end if;
  select count(*) into n from inventory_adjustments
    where flavor_id = l.flavor_id and sede = 'principal' and created_at >= l.created_at
      and not starts_with(coalesce(reason, ''), 'Retiro lote ' || l.codigo || ': ');
  if n > 0 then v_motivos := v_motivos || (n || (case when n = 1 then ' ajuste o conteo' else ' ajustes o conteos' end))::text; end if;
  if exists (select 1 from conteo_items where lote_mas_viejo_id = p_id) then v_motivos := v_motivos || 'un conteo que lo usa'::text; end if;
  if array_length(v_motivos, 1) > 0 then
    raise exception 'No se puede eliminar el lote %: desde que se registró ya hubo % de % en Principal. Para no descuadrar el stock, el admin debe retirarlo (queda anotado con motivo)',
      l.codigo, array_to_string(v_motivos, ', '), coalesce(v_sabor, 'ese sabor');
  end if;

  select coalesce((select quantity_calculated from stock_calculated where flavor_id = l.flavor_id and sede = 'principal'), 0) into v_antes;

  delete from lote_insumos where lote_id = p_id;
  delete from lotes_cliente where lote_id = p_id;
  delete from inventory_adjustments
    where flavor_id = l.flavor_id and sede = 'principal'
      and starts_with(coalesce(reason, ''), 'Retiro lote ' || l.codigo || ': ');
  delete from lotes where id = p_id;
  if l.production_log_id is not null then delete from production_log where id = l.production_log_id; end if;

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
end $function$;

CREATE OR REPLACE FUNCTION public.actualizar_lote(p_id uuid, p_cantidad integer, p_observaciones text)
 RETURNS lotes
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE l public.lotes; v_desp int;
BEGIN
  SELECT * INTO l FROM lotes WHERE id = p_id FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Lote no encontrado'; END IF;
  IF has_role(auth.uid(),'admin') THEN
    IF p_cantidad IS NULL OR p_cantidad <= 0 THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;
    SELECT COALESCE(SUM(cantidad),0) INTO v_desp FROM lote_despachos WHERE lote_id = p_id;
    IF p_cantidad < v_desp THEN RAISE EXCEPTION 'La cantidad no puede ser menor a lo despachado (%)', v_desp; END IF;
    UPDATE lotes SET cantidad = p_cantidad, observaciones = NULLIF(trim(p_observaciones),''), updated_at = now()
      WHERE id = p_id RETURNING * INTO l;
    IF l.production_log_id IS NOT NULL THEN
      UPDATE production_log SET quantity = p_cantidad WHERE id = l.production_log_id;
    END IF;
  ELSIF can_edit_lote_detalle(p_id) THEN
    UPDATE lotes SET observaciones = NULLIF(trim(p_observaciones),''), updated_at = now()
      WHERE id = p_id RETURNING * INTO l;
  ELSE
    RAISE EXCEPTION 'Sin permiso para editar este lote';
  END IF;
  RETURN l;
END $function$;

-- 2) Quitar las funciones nuevas (las tablas lote_aportes y lote_uniones se dejan)
drop function if exists public.agregar_a_lote(uuid, uuid, integer);
drop function if exists public.unir_lotes(uuid, uuid, uuid[]);
drop function if exists public.deshacer_aporte(uuid);
drop function if exists public._motivos_no_borrar(uuid, timestamptz, text, uuid);
```

La app (versión con "Misma mezcla" y "Unir lotes") llama a `agregar_a_lote`, `unir_lotes` y `deshacer_aporte`: si se revierte la base, hay que publicar también la versión anterior de la app (commit anterior a esta función).
