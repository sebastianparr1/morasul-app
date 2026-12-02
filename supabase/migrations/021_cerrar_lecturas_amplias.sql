-- Paso 2 de 2: limitar las lecturas amplias. Solo CAMBIA políticas de lectura (SELECT); no toca tablas, columnas, triggers ni vistas.
-- Requiere la 020 (el stock ya no depende de poder leer ventas/ajustes/envíos) y la app nueva publicada (el Panel usa ventas_panel).
-- Para revertir: docs/13-revertir-lecturas.md
--
-- Qué ve cada rol después:
--   Admin        todo.
--   Producción   ventas (órdenes y líneas) y correcciones SOLO de Principal, más los fiados de las dos sedes (la pantalla Deudas los muestra);
--                lotes, envíos, insumos; configuración: precios y umbrales.
--   Venta        lo mismo con Gacha.
--   Observador   solo lo que alimenta el Panel (stock, unidades vendidas por sabor, última producción, sabores): sin ventas, pagos, correcciones,
--                ajustes, lotes, envíos ni configuración sensible.
-- Nada de esto cambia lo que pueden ESCRIBIR (eso ya está cerrado: solo por funciones).

-- Ventas: su sede (admin todas) + fiados (visibles para los tres roles, igual que Deudas)
drop policy if exists auth_read_sales on public.sales_log;
create policy sales_log_read on public.sales_log for select to authenticated
  using (sede_permitida(sede) or exists (select 1 from public.deudas d where d.sale_order_id = sales_log.order_id));
drop policy if exists so_read on public.sales_orders;
create policy sales_orders_read on public.sales_orders for select to authenticated
  using (sede_permitida(sede) or exists (select 1 from public.deudas d where d.sale_order_id = sales_orders.id));
drop policy if exists venta_correcciones_read on public.venta_correcciones;
create policy venta_correcciones_read on public.venta_correcciones for select to authenticated
  using (exists (select 1 from public.sales_orders o where o.id = venta_correcciones.order_id and sede_permitida(o.sede)));

-- Ajustes de inventario y caché de stock: solo admin (el stock que ven los demás sale de la vista stock_disponible)
drop policy if exists auth_read_adjustments on public.inventory_adjustments;
create policy adjustments_read on public.inventory_adjustments for select to authenticated using (has_role(auth.uid(), 'admin'::app_role));
drop policy if exists auth_read_stock on public.stock;
create policy stock_read on public.stock for select to authenticated using (has_role(auth.uid(), 'admin'::app_role));

-- Configuración: los demás roles solo leen precios y umbrales (la base de caja y las fechas de etapa son del admin)
drop policy if exists config_read on public.configuracion;
create policy config_read on public.configuracion for select to authenticated
  using (clave like 'precio\_%' or clave in ('stock_bajo_umbral', 'dias_alerta_vencimiento'));

-- Usuarios y permisos de pestañas: cada quien los suyos; el admin todos
drop policy if exists auth_read_roles on public.user_roles;
create policy roles_read on public.user_roles for select to authenticated using (user_id = auth.uid() or has_role(auth.uid(), 'admin'::app_role));
drop policy if exists auth_read_tab_permissions on public.user_tab_permissions;
create policy tab_permissions_read on public.user_tab_permissions for select to authenticated using (user_id = auth.uid() or has_role(auth.uid(), 'admin'::app_role));

-- Lotes, despachos, insumos, suministros y envíos: admin, Producción y Venta (el Observador no los necesita)
drop policy if exists auth_read_lotes on public.lotes;
create policy lotes_read on public.lotes for select to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role) or has_role(auth.uid(), 'seller'::app_role));
drop policy if exists auth_read_lote_despachos on public.lote_despachos;
create policy lote_despachos_read on public.lote_despachos for select to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role) or has_role(auth.uid(), 'seller'::app_role));
drop policy if exists auth_read_lote_insumos on public.lote_insumos;
create policy lote_insumos_read on public.lote_insumos for select to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role) or has_role(auth.uid(), 'seller'::app_role));
drop policy if exists auth_read_supplies on public.supplies;
create policy supplies_read on public.supplies for select to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role) or has_role(auth.uid(), 'seller'::app_role));
drop policy if exists auth_read_receptions on public.receptions;
create policy receptions_read on public.receptions for select to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role) or has_role(auth.uid(), 'seller'::app_role));
drop policy if exists auth_read_reception_items on public.reception_items;
create policy reception_items_read on public.reception_items for select to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role) or has_role(auth.uid(), 'seller'::app_role));

-- Tablas de la aplicación anterior (vacías y sin uso): solo admin
drop policy if exists auth_read_clients on public.clients;
create policy clients_read on public.clients for select to authenticated using (has_role(auth.uid(), 'admin'::app_role));
drop policy if exists auth_read_client_orders on public.client_orders;
create policy client_orders_read on public.client_orders for select to authenticated using (has_role(auth.uid(), 'admin'::app_role));
drop policy if exists auth_read_client_order_items on public.client_order_items;
create policy client_order_items_read on public.client_order_items for select to authenticated using (has_role(auth.uid(), 'admin'::app_role));
