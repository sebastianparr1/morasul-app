-- "Eliminar venta" = ANULAR CON REGISTRO. Solo AGREGA una función y ajusta dos funciones de lectura; no toca tablas, columnas, triggers ni vistas.
-- La venta deja de contar (dinero, stock, métricas, deuda) pero queda anotada en venta_correcciones con quién, cuándo, el motivo y cómo era antes.

create or replace function anular_venta(p_anulacion_id uuid, p_venta_id uuid, p_motivo text, p_cuando timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_order uuid; o sales_orders%rowtype; v_antes jsonb; v_despues jsonb; v_viejos uuid[]; v_deuda jsonb;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio'; end if;
  perform pg_advisory_xact_lock(hashtext('correccion:' || p_anulacion_id::text));
  select order_id into v_order from venta_correcciones where id = p_anulacion_id;
  if found then return v_order; end if;                                   -- reintento con el mismo UUID: no duplica

  select order_id into v_order from ventas_cliente where client_id = p_venta_id;  -- el UUID del celular o el id de la orden
  v_order := coalesce(v_order, p_venta_id);
  perform pg_advisory_xact_lock(hashtext('orden:' || v_order::text));
  select * into o from sales_orders where id = v_order for update;
  if not found then raise exception 'Venta no encontrada'; end if;
  if not sede_permitida(o.sede) then raise exception 'No tienes permiso para eliminar ventas de esta sede'; end if;
  if exists (select 1 from deudas where sale_order_id = v_order and estado = 'pagada') then
    raise exception 'Esta deuda ya está pagada; no se puede eliminar la venta';
  end if;
  if o.total = 0 and not exists (select 1 from sales_log where order_id = v_order) then return v_order; end if;   -- ya estaba anulada

  v_antes := orden_snapshot(v_order);
  select jsonb_agg(jsonb_build_object('nombre', d.nombre, 'monto', d.monto)) into v_deuda from deudas d where d.sale_order_id = v_order;
  if v_deuda is not null then v_antes := v_antes || jsonb_build_object('deuda_cancelada', v_deuda); end if;
  select array_agg(distinct flavor_id) into v_viejos from sales_log where order_id = v_order;

  update sales_orders set total = 0, amount_cash = 0, amount_nequi = 0, amount_llave = 0 where id = v_order;
  delete from deudas where sale_order_id = v_order and estado = 'pendiente';   -- deudas.monto debe ser > 0: la deuda cancelada queda anotada arriba
  delete from sales_log where order_id = v_order;
  insert into stock (flavor_id, sede, quantity, updated_at)
    select sc.flavor_id, sc.sede, sc.quantity_calculated, now() from stock_calculated sc
    where sc.sede = o.sede and sc.flavor_id = any(coalesce(v_viejos, '{}'))
  on conflict (flavor_id, sede) do update set quantity = excluded.quantity, updated_at = now();

  v_despues := orden_snapshot(v_order) || jsonb_build_object('anulada', true);
  insert into venta_correcciones (id, order_id, motivo, antes, despues, por, cuando)
  values (p_anulacion_id, v_order, trim(p_motivo), v_antes, v_despues, auth.uid(), least(coalesce(p_cuando, now()), now()));
  return v_order;
end $$;
revoke all on function anular_venta(uuid, uuid, text, timestamptz) from public, anon;
grant execute on function anular_venta(uuid, uuid, text, timestamptz) to authenticated;

-- Las ventas anuladas (total 0) no cuentan como "venta" en Métricas/informe: ni en el número de ventas ni en el valor por venta.
do $$
declare d text;
begin
  d := pg_get_functiondef('public._reporte_periodo(date,date)'::regprocedure);
  if position('count(*)::int as ordenes' in d) = 0 then raise exception '_reporte_periodo cambió: revisar'; end if;
  execute replace(d, 'count(*)::int as ordenes', 'count(*) filter (where so.total > 0)::int as ordenes');
end $$;

-- En el Historial del admin, una venta anulada se ve como "Anulada" (antes diría "Fiado" por tener pagos en 0).
do $$
declare d text;
begin
  d := pg_get_functiondef('public.historial_movimientos(date,date)'::regprocedure);
  if position($q$''), 'Fiado'),$q$ in d) = 0 then raise exception 'historial_movimientos cambió: revisar'; end if;
  execute replace(d, $q$''), 'Fiado'),$q$, $q$''), case when o.total = 0 then 'Anulada' else 'Fiado' end),$q$);
end $$;
