-- Morasul Cream: migración 007 (Fase 6, Gastos y deudas). SOLO AGREGA, salvo políticas/funciones propias de la 001-003:
--  * reemplaza gastos_read / gastos_insert / gastos_update_admin (de la 001, sin uso todavía) para que RLS aplique la sede
--  * reemplaza corregir_venta (de la 003) para que sepa corregir una venta fiada
-- No toca tablas, columnas, triggers ni stock_calculated.

-- ============ GASTOS ============
-- "Ver el historial de gastos": admin todas las sedes; Producción y Venta solo la suya; el Observador nada.
-- Se registra, edita y anula SOLO por las funciones de abajo (no hay insert/update directo).
drop policy if exists gastos_read on gastos;
drop policy if exists gastos_insert on gastos;
drop policy if exists gastos_update_admin on gastos;
create policy gastos_read on gastos for select to authenticated using (sede_permitida(sede));
create policy gasto_cambios_read on gasto_cambios for select to authenticated using (has_role(auth.uid(),'admin'));

-- Recibos: bucket privado. Cada quien sube a su carpeta (<user_id>/<gasto_id>.jpg); ve la foto quien la subió
-- o quien puede ver el gasto (su sede; el admin todas).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recibos', 'recibos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy recibos_subir on storage.objects for insert to authenticated with check (
  bucket_id = 'recibos' and (storage.foldername(name))[1] = auth.uid()::text
  and (has_role(auth.uid(),'admin') or has_role(auth.uid(),'production') or has_role(auth.uid(),'seller')));
create policy recibos_reemplazar on storage.objects for update to authenticated using (
  bucket_id = 'recibos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy recibos_ver on storage.objects for select to authenticated using (
  bucket_id = 'recibos' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from gastos g where g.foto_path = storage.objects.name and sede_permitida(g.sede))));

-- Registrar un gasto. El id lo genera el celular (UUID): reenviar no duplica. Hora y fecha (Bogotá) = las del celular.
create or replace function registrar_gasto(
  p_id uuid, p_sede text, p_categoria text, p_concepto text, p_monto integer, p_origen text,
  p_foto_path text default null, p_creado timestamptz default now()
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_ts timestamptz;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not sede_permitida(p_sede) then raise exception 'No tienes permiso para registrar gastos en esta sede'; end if;
  if coalesce(trim(p_concepto), '') = '' then raise exception 'Escribe en qué se gastó'; end if;
  if p_monto is null or p_monto <= 0 then raise exception 'El monto debe ser mayor que 0'; end if;
  if p_foto_path is not null and p_foto_path not like auth.uid()::text || '/%' then raise exception 'Foto inválida'; end if;
  perform pg_advisory_xact_lock(hashtext('gasto:' || p_id::text));
  if exists (select 1 from gastos where id = p_id) then return p_id; end if;
  v_ts := least(coalesce(p_creado, now()), now());
  insert into gastos (id, fecha, sede, categoria, concepto, monto, origen, foto_path, creado_por, creado_en)
  values (p_id, (v_ts at time zone 'America/Bogota')::date, p_sede, p_categoria, left(trim(p_concepto), 200), p_monto, p_origen, p_foto_path, auth.uid(), v_ts);
  return p_id;
end $$;

-- Editar (solo admin, con motivo). Guarda antes/después en gasto_cambios y marca el gasto "Editado".
create or replace function editar_gasto(
  p_cambio_id uuid, p_gasto_id uuid, p_monto integer, p_concepto text, p_categoria text, p_motivo text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare g gastos; v_antes jsonb;
begin
  if not has_role(auth.uid(),'admin') then raise exception 'Solo el admin puede editar gastos'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio'; end if;
  if p_monto is null or p_monto <= 0 then raise exception 'El monto debe ser mayor que 0'; end if;
  if coalesce(trim(p_concepto), '') = '' then raise exception 'Escribe en qué se gastó'; end if;
  perform pg_advisory_xact_lock(hashtext('gasto-cambio:' || p_cambio_id::text));
  if exists (select 1 from gasto_cambios where id = p_cambio_id) then return p_gasto_id; end if;
  select * into g from gastos where id = p_gasto_id for update;
  if g.id is null then raise exception 'Gasto no encontrado'; end if;
  if g.anulado then raise exception 'Este gasto ya está anulado'; end if;
  v_antes := jsonb_build_object('monto', g.monto, 'concepto', g.concepto, 'categoria', g.categoria);
  update gastos set monto = p_monto, concepto = left(trim(p_concepto), 200), categoria = p_categoria, editado = true, motivo_cambio = trim(p_motivo)
    where id = p_gasto_id;
  insert into gasto_cambios (id, gasto_id, tipo, antes, despues, motivo, por)
  values (p_cambio_id, p_gasto_id, 'edicion', v_antes, jsonb_build_object('monto', p_monto, 'concepto', left(trim(p_concepto), 200), 'categoria', p_categoria), trim(p_motivo), auth.uid());
  return p_gasto_id;
end $$;

-- Anular (solo admin, con motivo). No se borra: queda anulado y aparece en la bitácora.
create or replace function anular_gasto(p_cambio_id uuid, p_gasto_id uuid, p_motivo text) returns uuid
language plpgsql security definer set search_path = public as $$
declare g gastos;
begin
  if not has_role(auth.uid(),'admin') then raise exception 'Solo el admin puede anular gastos'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio'; end if;
  perform pg_advisory_xact_lock(hashtext('gasto-cambio:' || p_cambio_id::text));
  if exists (select 1 from gasto_cambios where id = p_cambio_id) then return p_gasto_id; end if;
  select * into g from gastos where id = p_gasto_id for update;
  if g.id is null then raise exception 'Gasto no encontrado'; end if;
  if g.anulado then return p_gasto_id; end if;
  update gastos set anulado = true, motivo_cambio = trim(p_motivo) where id = p_gasto_id;
  insert into gasto_cambios (id, gasto_id, tipo, antes, despues, motivo, por)
  values (p_cambio_id, p_gasto_id, 'anulacion', jsonb_build_object('monto', g.monto, 'concepto', g.concepto, 'categoria', g.categoria), null, trim(p_motivo), auth.uid());
  return p_gasto_id;
end $$;

-- ============ FIADO Y DEUDAS ============
-- Lectura de deudas: admin, Producción y Venta (docs/01: cualquiera con acceso a Ventas anota y marca pagado). Escritura solo por funciones.
create policy deudas_read on deudas for select to authenticated using (
  has_role(auth.uid(),'admin') or has_role(auth.uid(),'production') or has_role(auth.uid(),'seller'));

-- Anotar un fiado: el stock baja (sales_log), el dinero NO cuenta (la orden queda con payment_type 'fiado' y pagos en 0).
-- registrar_orden exige pagos = total, por eso el fiado tiene su propia función. Idempotente con el UUID del celular.
create or replace function registrar_fiado(p_client_id uuid, p_sede text, p_creada timestamptz, p_lines jsonb, p_nombre text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_ts timestamptz; v_total numeric := 0; l jsonb; v_shift text; v_inactivo text; v_nombre text := left(trim(coalesce(p_nombre, '')), 60);
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not sede_permitida(p_sede) then raise exception 'No tienes permiso para vender en esta sede'; end if;
  if v_nombre = '' then raise exception 'Escribe quién se lo lleva fiado'; end if;
  perform pg_advisory_xact_lock(hashtext('venta:' || p_client_id::text));
  select order_id into v_id from ventas_cliente where client_id = p_client_id;
  if found then return v_id; end if;
  if jsonb_array_length(coalesce(p_lines,'[]'::jsonb)) = 0 then raise exception 'La orden no tiene productos'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if (l->>'quantity')::int <= 0 or (l->>'unit_price')::numeric < 0 then raise exception 'Línea inválida'; end if;
    v_total := v_total + (l->>'quantity')::int * (l->>'unit_price')::numeric;
  end loop;
  if v_total <= 0 then raise exception 'El total debe ser mayor que 0'; end if;
  select f.name into v_inactivo from jsonb_array_elements(p_lines) x join flavors f on f.id = (x->>'flavor_id')::uuid where not coalesce(f.active, false) limit 1;
  if v_inactivo is not null then raise exception 'El sabor % ya no se vende', trim(v_inactivo); end if;

  v_ts := least(coalesce(p_creada, now()), now());
  v_shift := case when extract(hour from v_ts at time zone 'America/Bogota') < 12 then 'morning' else 'afternoon' end;
  insert into sales_orders (date, sede, total, payment_type, amount_cash, amount_nequi, amount_llave, observation, created_by, created_at)
  values ((v_ts at time zone 'America/Bogota')::date, p_sede, v_total, 'fiado', 0, 0, 0, null, auth.uid(), v_ts) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into sales_log (date, flavor_id, quantity, unit_price, shift, sede, observation, created_by, order_id, created_at)
    values ((v_ts at time zone 'America/Bogota')::date, (l->>'flavor_id')::uuid, (l->>'quantity')::int, (l->>'unit_price')::numeric, v_shift, p_sede, null, auth.uid(), v_id, v_ts);
  end loop;
  insert into deudas (sale_order_id, sede, nombre, monto, creada_por, creada_en) values (v_id, p_sede, v_nombre, v_total::int, auth.uid(), v_ts);
  insert into ventas_cliente (client_id, order_id) values (p_client_id, v_id);
  return v_id;
end $$;

-- "Ya pagó": siempre se paga completo (todas las deudas de la persona). El dinero cuenta en el día en que se marca (hora del celular),
-- NO en el día de la venta: queda en deudas.pagada_en / pagada_metodo. Idempotente: lo que ya estaba pagado no se vuelve a tocar.
create or replace function pagar_deudas(p_deuda_ids uuid[], p_metodo text, p_cuando timestamptz default now()) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if not (has_role(auth.uid(),'admin') or has_role(auth.uid(),'production') or has_role(auth.uid(),'seller')) then raise exception 'Sin permiso para marcar deudas'; end if;
  if p_metodo not in ('efectivo','nequi','llave') then raise exception 'Método de pago inválido'; end if;
  update deudas set estado = 'pagada', pagada_en = least(coalesce(p_cuando, now()), now()), pagada_metodo = p_metodo, pagada_por = auth.uid()
    where id = any(p_deuda_ids) and estado = 'pendiente';
  get diagnostics n = row_count;
  return n;
end $$;

-- Corregir una venta (reemplaza la de la 003): ahora también corrige ventas fiadas.
-- Fiado: solo se cambian los helados (los pagos siguen en 0) y el monto de la deuda sigue al total; si la deuda ya está pagada no se corrige.
create or replace function corregir_venta(
  p_correccion_id uuid, p_venta_id uuid, p_lines jsonb,
  p_cash numeric, p_nequi numeric, p_llave numeric, p_motivo text, p_cuando timestamptz default now()
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_order uuid; o sales_orders%rowtype; v_antes jsonb; v_despues jsonb;
  v_total numeric := 0; l jsonb; v_types int; v_viejos uuid[]; v_inactivo text; v_fiado boolean;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio'; end if;
  perform pg_advisory_xact_lock(hashtext('correccion:' || p_correccion_id::text));
  select order_id into v_order from venta_correcciones where id = p_correccion_id;
  if found then return v_order; end if;

  select order_id into v_order from ventas_cliente where client_id = p_venta_id;
  v_order := coalesce(v_order, p_venta_id);
  perform pg_advisory_xact_lock(hashtext('orden:' || v_order::text));
  select * into o from sales_orders where id = v_order for update;
  if not found then raise exception 'Venta no encontrada'; end if;
  if not sede_permitida(o.sede) then raise exception 'No tienes permiso para corregir ventas de esta sede'; end if;
  v_fiado := o.payment_type = 'fiado';
  if v_fiado and exists (select 1 from deudas where sale_order_id = v_order and estado = 'pagada') then
    raise exception 'Esta deuda ya está pagada; no se puede corregir la venta';
  end if;

  if jsonb_array_length(coalesce(p_lines,'[]'::jsonb)) = 0 then raise exception 'La venta no tiene productos'; end if;
  if coalesce(p_cash,0) < 0 or coalesce(p_nequi,0) < 0 or coalesce(p_llave,0) < 0 then raise exception 'Montos inválidos'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if (l->>'quantity')::int <= 0 or (l->>'unit_price')::numeric < 0 then raise exception 'Línea inválida'; end if;
    v_total := v_total + (l->>'quantity')::int * (l->>'unit_price')::numeric;
  end loop;
  if v_fiado then
    if coalesce(p_cash,0) + coalesce(p_nequi,0) + coalesce(p_llave,0) <> 0 then raise exception 'Una venta fiada no lleva pagos hasta que paguen'; end if;
    if v_total <= 0 then raise exception 'El total debe ser mayor que 0'; end if;
  elsif round(coalesce(p_cash,0) + coalesce(p_nequi,0) + coalesce(p_llave,0), 2) <> round(v_total, 2) then
    raise exception 'La suma de los pagos no coincide con el total (%)', v_total;
  end if;
  select f.name into v_inactivo from jsonb_array_elements(p_lines) x
    join flavors f on f.id = (x->>'flavor_id')::uuid
    where not coalesce(f.active, false)
      and not exists (select 1 from sales_log sl where sl.order_id = v_order and sl.flavor_id = f.id) limit 1;
  if v_inactivo is not null then raise exception 'El sabor % ya no se vende', trim(v_inactivo); end if;

  v_antes := orden_snapshot(v_order);
  select array_agg(distinct flavor_id) into v_viejos from sales_log where order_id = v_order;
  v_types := (case when p_cash > 0 then 1 else 0 end) + (case when p_nequi > 0 then 1 else 0 end) + (case when p_llave > 0 then 1 else 0 end);

  update sales_orders set total = v_total,
    payment_type = case when v_fiado then 'fiado' when v_types > 1 then 'mixto' else 'unico' end,
    amount_cash = coalesce(p_cash,0), amount_nequi = coalesce(p_nequi,0), amount_llave = coalesce(p_llave,0)
    where id = v_order;
  if v_fiado then update deudas set monto = v_total::int where sale_order_id = v_order and estado = 'pendiente'; end if;
  delete from sales_log where order_id = v_order;
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into sales_log (date, flavor_id, quantity, unit_price, shift, sede, observation, created_by, order_id, created_at)
    values (o.date, (l->>'flavor_id')::uuid, (l->>'quantity')::int, (l->>'unit_price')::numeric,
            case when extract(hour from o.created_at at time zone 'America/Bogota') < 12 then 'morning' else 'afternoon' end,
            o.sede, o.observation, o.created_by, v_order, o.created_at);
  end loop;
  insert into stock (flavor_id, sede, quantity, updated_at)
    select sc.flavor_id, sc.sede, sc.quantity_calculated, now() from stock_calculated sc
    where sc.sede = o.sede and sc.flavor_id = any(coalesce(v_viejos, '{}'))
  on conflict (flavor_id, sede) do update set quantity = excluded.quantity, updated_at = now();

  v_despues := orden_snapshot(v_order);
  insert into venta_correcciones (id, order_id, motivo, antes, despues, por, cuando)
  values (p_correccion_id, v_order, trim(p_motivo), v_antes, v_despues, auth.uid(), least(coalesce(p_cuando, now()), now()));
  return v_order;
end $$;

revoke all on function registrar_gasto(uuid, text, text, text, integer, text, text, timestamptz) from public, anon;
revoke all on function editar_gasto(uuid, uuid, integer, text, text, text) from public, anon;
revoke all on function anular_gasto(uuid, uuid, text) from public, anon;
revoke all on function registrar_fiado(uuid, text, timestamptz, jsonb, text) from public, anon;
revoke all on function pagar_deudas(uuid[], text, timestamptz) from public, anon;
grant execute on function registrar_gasto(uuid, text, text, text, integer, text, text, timestamptz) to authenticated;
grant execute on function editar_gasto(uuid, uuid, integer, text, text, text) to authenticated;
grant execute on function anular_gasto(uuid, uuid, text) to authenticated;
grant execute on function registrar_fiado(uuid, text, timestamptz, jsonb, text) to authenticated;
grant execute on function pagar_deudas(uuid[], text, timestamptz) to authenticated;
