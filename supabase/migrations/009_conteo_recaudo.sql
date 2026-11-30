-- Morasul Cream: migración 009 (Fase 7: conteo y recaudo; y pedido devuelto que vuelve a "por despachar").
-- SOLO AGREGA columnas con default/nulas, funciones, políticas de lectura y reemplaza funciones y la vista stock_disponible que son míos
-- (devolver_envio, despachar_pedido, stock_disponible). No toca triggers, stock_calculated ni tablas del sistema anterior.

-- ============ 1) Un pedido cuyo envío se devuelve vuelve a "por despachar" ============
alter table pedidos add column if not exists nota text;
alter table pedidos add column if not exists envio_devuelto_id uuid references receptions(id);

create or replace function devolver_envio(
  p_accion_id uuid, p_reception_id uuid, p_motivo text, p_cuando timestamptz default now(), p_detalle text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare r receptions; v_ts timestamptz; v_motivo text := trim(coalesce(p_motivo, '')); v_pedido uuid;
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
  -- Si el envío venía de un pedido, el pedido vuelve a "por despachar" (con la nota); el envío devuelto queda anotado
  update pedidos set estado = 'pedido', reception_id = null, despachado_en = null, envio_devuelto_id = p_reception_id,
         nota = 'Envío devuelto, falta despachar'
    where reception_id = p_reception_id and estado = 'despachado' returning id into v_pedido;

  insert into alertas (tipo, titulo, detalle, para_roles, ruta)
  values ('envio_admin', 'El admin devolvió un envío a Principal',
          coalesce(nullif(left(trim(p_detalle), 400), ''), 'Los helados volvieron a Principal.')
            || case when v_pedido is not null then ' El pedido volvió a "por despachar".' else '' end || ' · Motivo: ' || v_motivo,
          array['seller'], '/envios?ver=historial');
  return p_reception_id;
end $$;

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
  update pedidos set estado = 'despachado', despachado_en = now(), reception_id = v_id, nota = null where id = p_pedido_id;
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

-- ============ 2) stock_disponible: envíos en tránsito durante un conteo ============
-- Un conteo (viernes o inicial) fija el inventario "tal como está en el congelador": lo que va en camino NO está en el conteo.
--  * Principal: lo enviado antes del conteo ya no estaba; si luego llega menos, el sobrante vuelve y suma (enviado − recibido).
--  * Gacha: lo que llegó confirmado DESPUÉS del conteo de Gacha de un envío creado ANTES del conteo no lo suma stock_calculated
--    (compara r.created_at con el ajuste); se suma aquí para que Gacha no pierda esos helados.
-- Todo sigue limitado a envíos desde configuracion.stock_disponible_desde (no cambia el stock histórico).
create or replace view stock_disponible with (security_invoker = true) as
with corte as (
  select coalesce((select valor::timestamptz from configuracion where clave = 'stock_disponible_desde'), now()) as desde
),
ultimo_ajuste as (
  select distinct on (flavor_id, sede) flavor_id, sede, created_at as ajuste_fecha
  from inventory_adjustments order by flavor_id, sede, created_at desc
),
en_camino as (
  select ri.flavor_id, sum(ri.quantity_sent)::bigint as q
  from reception_items ri join receptions r on r.id = ri.reception_id
  where r.status = 'pendiente' group by 1
),
salen_de_principal as (
  select ri.flavor_id, sum(ri.quantity_sent)::bigint as q
  from reception_items ri join receptions r on r.id = ri.reception_id
  left join ultimo_ajuste a on a.flavor_id = ri.flavor_id and a.sede = 'principal'
  where r.status = 'pendiente' and (a.ajuste_fecha is null or r.created_at > a.ajuste_fecha) group by 1
),
ajuste_confirmados as (
  select ri.flavor_id, sum(ri.quantity_sent - coalesce(ri.quantity_received, ri.quantity_sent))::bigint as q
  from reception_items ri join receptions r on r.id = ri.reception_id
  cross join corte c
  left join ultimo_ajuste a on a.flavor_id = ri.flavor_id and a.sede = 'principal'
  where r.status in ('confirmada','editada') and r.created_at >= c.desde
    and (a.ajuste_fecha is null or coalesce(r.confirmed_at, r.created_at) > a.ajuste_fecha) group by 1
),
llegan_a_gacha_tarde as (
  select ri.flavor_id, sum(coalesce(ri.quantity_received, 0))::bigint as q
  from reception_items ri join receptions r on r.id = ri.reception_id
  cross join corte c
  join ultimo_ajuste a on a.flavor_id = ri.flavor_id and a.sede = 'gacha'
  where r.status in ('confirmada','editada') and r.created_at >= c.desde
    and r.created_at <= a.ajuste_fecha and coalesce(r.confirmed_at, r.created_at) > a.ajuste_fecha group by 1
)
select sc.flavor_id, sc.flavor_name, sc.sede, sc.quantity_calculated,
       (case when sc.sede = 'principal' then sc.quantity_calculated - coalesce(sp.q, 0) + coalesce(ac.q, 0)
             when sc.sede = 'gacha' then sc.quantity_calculated + coalesce(lg.q, 0)
             else sc.quantity_calculated end)::bigint as quantity_disponible,
       (case when sc.sede = 'gacha' then coalesce(ec.q, 0) else 0 end)::bigint as en_camino
from stock_calculated sc
left join en_camino ec on ec.flavor_id = sc.flavor_id
left join salen_de_principal sp on sp.flavor_id = sc.flavor_id
left join ajuste_confirmados ac on ac.flavor_id = sc.flavor_id
left join llegan_a_gacha_tarde lg on lg.flavor_id = sc.flavor_id;

-- ============ 3) Conteo ============
alter table conteos add column if not exists tipo text not null default 'viernes' check (tipo in ('viernes','inicial'));
alter table conteo_items add column if not exists lote_mas_viejo_id uuid references lotes(id);

create policy conteos_read on conteos for select to authenticated using (sede_permitida(sede));
create policy conteo_items_read on conteo_items for select to authenticated using (
  exists (select 1 from conteos c where c.id = conteo_id and sede_permitida(c.sede)));

-- Conteo del viernes: el stock esperado es stock_disponible (lo manda el celular). Cada diferencia se aplica sola como un
-- ajuste de inventario con motivo "Conteo del viernes" (con la hora real del conteo) y se avisa al admin. Idempotente por p_id.
create or replace function registrar_conteo(p_id uuid, p_sede text, p_creado timestamptz, p_items jsonb, p_detalle text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_ts timestamptz; it jsonb; v_esp int; v_cont int; v_fid uuid; v_lote uuid; v_nota text; f flavors; v_dif int := 0; v_lista text[] := '{}';
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not sede_permitida(p_sede) then raise exception 'No tienes permiso para contar esta sede'; end if;
  if jsonb_array_length(coalesce(p_items,'[]'::jsonb)) = 0 then raise exception 'El conteo está vacío'; end if;
  perform pg_advisory_xact_lock(hashtext('conteo:' || p_id::text));
  if exists (select 1 from conteos where id = p_id) then return p_id; end if;

  v_ts := least(coalesce(p_creado, now()), now());
  insert into conteos (id, fecha, sede, hecho_por, creado_en, tipo) values (p_id, (v_ts at time zone 'America/Bogota')::date, p_sede, auth.uid(), v_ts, 'viernes');
  for it in select * from jsonb_array_elements(p_items) loop
    v_fid := (it->>'flavor_id')::uuid; v_esp := (it->>'esperado')::int; v_cont := (it->>'contado')::int;
    if v_cont is null or v_cont < 0 or v_esp is null then raise exception 'Cantidad inválida en el conteo'; end if;
    select * into f from flavors where id = v_fid;
    if f.id is null or not coalesce(f.active, false) then raise exception 'Hay un sabor que ya no se cuenta'; end if;
    v_lote := nullif(it->>'lote_id', '')::uuid; v_nota := nullif(trim(coalesce(it->>'nota', '')), '');
    insert into conteo_items (conteo_id, flavor_id, esperado, contado, nota, lote_mas_viejo_id) values (p_id, v_fid, v_esp, v_cont, v_nota, v_lote);
    if v_cont <> v_esp then
      insert into inventory_adjustments (flavor_id, sede, old_value, new_value, reason, adjusted_by, created_at)
      values (v_fid, p_sede, v_esp, v_cont, 'Conteo del viernes' || coalesce(': ' || v_nota, ''), auth.uid(), v_ts);
      v_dif := v_dif + 1;
      v_lista := v_lista || (trim(f.name) || ' ' || abs(v_cont - v_esp)::text || case when v_cont < v_esp then ' menos' else ' más' end);
    end if;
  end loop;

  if v_dif > 0 then
    insert into alertas (tipo, titulo, detalle, para_roles, ruta)
    values ('diferencia_conteo', 'Diferencias en el conteo del viernes',
            coalesce(nullif(left(trim(p_detalle), 500), ''), (case p_sede when 'gacha' then 'Gacha' else 'Principal' end) || ': ' || array_to_string(v_lista, ' · '))
              || ' · Se ajustó solo y quedó anotado.', array['admin'], '/conteo');
  end if;
  return p_id;
end $$;

-- Conteo inicial (solo admin): fija el inventario de UNA sede, sabor por sabor, para arrancar la nueva etapa de cero.
-- Ajusta TODOS los sabores activos (aunque coincidan), con el motivo "Conteo inicial, nueva etapa", y NO genera alertas de diferencia.
-- También marca el inicio de la etapa de la sede (configuracion.etapa_inicio_<sede>): desde ahí cuenta el primer recaudo.
create or replace function registrar_conteo_inicial(p_id uuid, p_sede text, p_creado timestamptz, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_ts timestamptz; it jsonb; v_esp int; v_cont int; v_fid uuid; f flavors; v_activos int; v_contados int;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not has_role(auth.uid(),'admin') then raise exception 'Solo el admin puede hacer el conteo inicial'; end if;
  if p_sede not in ('principal','gacha') then raise exception 'Sede inválida'; end if;
  perform pg_advisory_xact_lock(hashtext('conteo:' || p_id::text));
  if exists (select 1 from conteos where id = p_id) then return p_id; end if;

  select count(*) into v_activos from flavors where coalesce(active, false);
  select count(distinct (x->>'flavor_id')::uuid) into v_contados from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) x
    join flavors fl on fl.id = (x->>'flavor_id')::uuid where coalesce(fl.active, false);
  if v_contados <> v_activos or jsonb_array_length(coalesce(p_items,'[]'::jsonb)) <> v_activos then
    raise exception 'El conteo inicial necesita todos los sabores (%, vienen %)', v_activos, v_contados;
  end if;

  v_ts := least(coalesce(p_creado, now()), now());
  insert into conteos (id, fecha, sede, hecho_por, creado_en, tipo) values (p_id, (v_ts at time zone 'America/Bogota')::date, p_sede, auth.uid(), v_ts, 'inicial');
  for it in select * from jsonb_array_elements(p_items) loop
    v_fid := (it->>'flavor_id')::uuid; v_esp := coalesce((it->>'esperado')::int, 0); v_cont := (it->>'contado')::int;
    if v_cont is null or v_cont < 0 then raise exception 'Cantidad inválida en el conteo'; end if;
    insert into conteo_items (conteo_id, flavor_id, esperado, contado) values (p_id, v_fid, v_esp, v_cont);
    insert into inventory_adjustments (flavor_id, sede, old_value, new_value, reason, adjusted_by, created_at)
    values (v_fid, p_sede, v_esp, v_cont, 'Conteo inicial, nueva etapa', auth.uid(), v_ts);
  end loop;
  insert into configuracion (clave, valor, descripcion)
  values ('etapa_inicio_' || p_sede, to_char(v_ts at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'Inicio de la nueva etapa (conteo inicial); desde aquí cuenta el primer recaudo')
  on conflict (clave) do update set valor = excluded.valor;
  return p_id;
end $$;

-- ============ 4) Recaudo (solo admin) ============
-- A recoger = efectivo vendido − gastos pagados en efectivo de esa sede, desde el último recaudo. Solo efectivo: Nequi y Llave van
-- directo a la cuenta. "Efectivo vendido" = pagos en efectivo de las ventas + deudas fiadas cobradas en efectivo (por el día que se cobran).
-- La base de caja (configuracion.base_caja_<sede>) NO se resta: es lo que se queda en la caja para vueltos (en la caja debe haber base + lo recogido).
-- Ventana: desde el último recaudo de la sede (su "hasta"); si no hay, desde el inicio de la etapa (conteo inicial); si no, desde el inicio de hoy.
create or replace function recaudo_calculo(p_sede text, p_hasta timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_desde timestamptz; v_ult timestamptz; v_hasta timestamptz := least(coalesce(p_hasta, now()), now());
  v_ventas numeric; v_deudas numeric; v_gastos numeric; v_digital numeric; v_base numeric; v_lista_g jsonb; v_lista_d jsonb;
begin
  if not has_role(auth.uid(),'admin') then raise exception 'Solo el admin puede ver el recaudo'; end if;
  if p_sede not in ('principal','gacha') then raise exception 'Sede inválida'; end if;
  select max(hasta) into v_ult from recaudos where sede = p_sede;
  v_desde := coalesce(v_ult,
    (select valor::timestamptz from configuracion where clave = 'etapa_inicio_' || p_sede),
    (date_trunc('day', now() at time zone 'America/Bogota') at time zone 'America/Bogota'));
  select coalesce(sum(amount_cash), 0), coalesce(sum(amount_nequi + amount_llave), 0) into v_ventas, v_digital
    from sales_orders where sede = p_sede and created_at > v_desde and created_at <= v_hasta;
  select coalesce(sum(monto) filter (where pagada_metodo = 'efectivo'), 0), coalesce(sum(monto) filter (where pagada_metodo <> 'efectivo'), 0) into v_deudas, v_base
    from deudas where sede = p_sede and estado = 'pagada' and pagada_en > v_desde and pagada_en <= v_hasta;
  v_digital := v_digital + v_base;
  select coalesce(sum(monto), 0), coalesce(jsonb_agg(jsonb_build_object('id', id, 'concepto', concepto, 'categoria', categoria, 'fecha', fecha, 'monto', monto) order by creado_en), '[]'::jsonb)
    into v_gastos, v_lista_g
    from gastos where sede = p_sede and origen = 'efectivo' and not anulado and creado_en > v_desde and creado_en <= v_hasta;
  select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'monto', monto) order by pagada_en), '[]'::jsonb) into v_lista_d
    from deudas where sede = p_sede and estado = 'pagada' and pagada_metodo = 'efectivo' and pagada_en > v_desde and pagada_en <= v_hasta;
  select coalesce((select valor::numeric from configuracion where clave = 'base_caja_' || p_sede), 0) into v_base;
  return jsonb_build_object(
    'sede', p_sede, 'desde', v_desde, 'hasta', v_hasta, 'hay_recaudo_anterior', v_ult is not null,
    'efectivo_ventas', v_ventas, 'efectivo_deudas', v_deudas, 'gastos_total', v_gastos,
    'esperado', (v_ventas + v_deudas - v_gastos)::int, 'base', v_base::int, 'en_caja', (v_base + v_ventas + v_deudas - v_gastos)::int,
    'digital', v_digital, 'gastos', v_lista_g, 'deudas_efectivo', v_lista_d);
end $$;

-- Registrar lo que se recogió. El esperado se vuelve a calcular en el servidor hasta el mismo instante que vio el admin.
create or replace function registrar_recaudo(p_id uuid, p_sede text, p_hasta timestamptz, p_recogido integer, p_nota text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c jsonb; v_desde timestamptz; v_hasta timestamptz;
begin
  if not has_role(auth.uid(),'admin') then raise exception 'Solo el admin puede registrar el recaudo'; end if;
  if p_recogido is null or p_recogido < 0 then raise exception 'El monto recogido no puede ser negativo'; end if;
  perform pg_advisory_xact_lock(hashtext('recaudo:' || p_sede));
  if exists (select 1 from recaudos where id = p_id) then return p_id; end if;
  c := recaudo_calculo(p_sede, p_hasta);
  v_desde := (c->>'desde')::timestamptz; v_hasta := (c->>'hasta')::timestamptz;
  if v_hasta <= v_desde then raise exception 'No hay nada nuevo por recoger desde el último recaudo'; end if;
  insert into recaudos (id, sede, desde, hasta, esperado, recogido, base, nota, recogido_por)
  values (p_id, p_sede, v_desde, v_hasta, (c->>'esperado')::int, p_recogido, (c->>'base')::int, nullif(trim(coalesce(p_nota, '')), ''), auth.uid());
  return p_id;
end $$;

revoke all on function registrar_conteo(uuid, text, timestamptz, jsonb, text) from public, anon;
revoke all on function registrar_conteo_inicial(uuid, text, timestamptz, jsonb) from public, anon;
revoke all on function recaudo_calculo(text, timestamptz) from public, anon;
revoke all on function registrar_recaudo(uuid, text, timestamptz, integer, text) from public, anon;
grant execute on function registrar_conteo(uuid, text, timestamptz, jsonb, text) to authenticated;
grant execute on function registrar_conteo_inicial(uuid, text, timestamptz, jsonb) to authenticated;
grant execute on function recaudo_calculo(text, timestamptz) to authenticated;
grant execute on function registrar_recaudo(uuid, text, timestamptz, integer, text) to authenticated;
