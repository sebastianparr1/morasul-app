# Revertir: limitar las lecturas amplias (migraciones 020 y 021)

Dos pasos. **021** cambia políticas de lectura (SELECT); **020** agrega la copia interna del stock y la función `ventas_panel`.
Para volver atrás: primero la sección A (021) y luego la B (020). No se pierde ningún dato: son permisos y vistas.

## A) Volver a las lecturas anteriores (021)
```sql
-- ventas
drop policy if exists sales_log_read on public.sales_log;
create policy auth_read_sales on public.sales_log as permissive for select to authenticated using (true);
drop policy if exists sales_orders_read on public.sales_orders;
create policy so_read on public.sales_orders as permissive for select to authenticated using (true);
drop policy if exists venta_correcciones_read on public.venta_correcciones;
create policy venta_correcciones_read on public.venta_correcciones as permissive for select to authenticated
  using (has_role(auth.uid(), 'admin'::app_role) or has_role(auth.uid(), 'production'::app_role) or has_role(auth.uid(), 'seller'::app_role));
-- ajustes y caché de stock
drop policy if exists adjustments_read on public.inventory_adjustments;
create policy auth_read_adjustments on public.inventory_adjustments as permissive for select to authenticated using (true);
drop policy if exists stock_read on public.stock;
create policy auth_read_stock on public.stock as permissive for select to authenticated using (true);
-- configuración y usuarios
drop policy if exists config_read on public.configuracion;
create policy config_read on public.configuracion as permissive for select to authenticated using (true);
drop policy if exists roles_read on public.user_roles;
create policy auth_read_roles on public.user_roles as permissive for select to authenticated using (true);
drop policy if exists tab_permissions_read on public.user_tab_permissions;
create policy auth_read_tab_permissions on public.user_tab_permissions as permissive for select to authenticated using (true);
-- lotes y envíos
drop policy if exists lotes_read on public.lotes;
create policy auth_read_lotes on public.lotes as permissive for select to authenticated using (true);
drop policy if exists lote_despachos_read on public.lote_despachos;
create policy auth_read_lote_despachos on public.lote_despachos as permissive for select to authenticated using (true);
drop policy if exists lote_insumos_read on public.lote_insumos;
create policy auth_read_lote_insumos on public.lote_insumos as permissive for select to authenticated using (true);
drop policy if exists supplies_read on public.supplies;
create policy auth_read_supplies on public.supplies as permissive for select to authenticated using (true);
drop policy if exists receptions_read on public.receptions;
create policy auth_read_receptions on public.receptions as permissive for select to authenticated using (true);
drop policy if exists reception_items_read on public.reception_items;
create policy auth_read_reception_items on public.reception_items as permissive for select to authenticated using (true);
-- tablas de la aplicación anterior
drop policy if exists clients_read on public.clients;
create policy auth_read_clients on public.clients as permissive for select to authenticated using (true);
drop policy if exists client_orders_read on public.client_orders;
create policy auth_read_client_orders on public.client_orders as permissive for select to authenticated using (true);
drop policy if exists client_order_items_read on public.client_order_items;
create policy auth_read_client_order_items on public.client_order_items as permissive for select to authenticated using (true);
```

## B) Volver a la vista anterior y quitar lo agregado (020)
Solo después de A: si no, el stock de los roles sin permiso de lectura saldría mal.
```sql
create or replace view public.stock_disponible as
 WITH corte AS (
         SELECT COALESCE(( SELECT configuracion.valor::timestamp with time zone AS valor
                   FROM configuracion
                  WHERE configuracion.clave = 'stock_disponible_desde'::text), now()) AS desde
        ), ultimo_ajuste AS (
         SELECT DISTINCT ON (inventory_adjustments.flavor_id, inventory_adjustments.sede) inventory_adjustments.flavor_id,
            inventory_adjustments.sede,
            inventory_adjustments.created_at AS ajuste_fecha
           FROM inventory_adjustments
          ORDER BY inventory_adjustments.flavor_id, inventory_adjustments.sede, inventory_adjustments.created_at DESC
        ), en_camino AS (
         SELECT ri.flavor_id,
            sum(ri.quantity_sent) AS q
           FROM reception_items ri
             JOIN receptions r ON r.id = ri.reception_id
          WHERE r.status = 'pendiente'::text
          GROUP BY ri.flavor_id
        ), salen_de_principal AS (
         SELECT ri.flavor_id,
            sum(ri.quantity_sent) AS q
           FROM reception_items ri
             JOIN receptions r ON r.id = ri.reception_id
             LEFT JOIN ultimo_ajuste a ON a.flavor_id = ri.flavor_id AND a.sede = 'principal'::text
          WHERE r.status = 'pendiente'::text AND (a.ajuste_fecha IS NULL OR r.created_at > a.ajuste_fecha)
          GROUP BY ri.flavor_id
        ), ajuste_confirmados AS (
         SELECT ri.flavor_id,
            sum(ri.quantity_sent - COALESCE(ri.quantity_received, ri.quantity_sent)) AS q
           FROM reception_items ri
             JOIN receptions r ON r.id = ri.reception_id
             CROSS JOIN corte c
             LEFT JOIN ultimo_ajuste a ON a.flavor_id = ri.flavor_id AND a.sede = 'principal'::text
          WHERE (r.status = ANY (ARRAY['confirmada'::text, 'editada'::text])) AND r.created_at >= c.desde AND (a.ajuste_fecha IS NULL OR COALESCE(r.confirmed_at, r.created_at) > a.ajuste_fecha)
          GROUP BY ri.flavor_id
        ), llegan_a_gacha_tarde AS (
         SELECT ri.flavor_id,
            sum(COALESCE(ri.quantity_received, 0)) AS q
           FROM reception_items ri
             JOIN receptions r ON r.id = ri.reception_id
             CROSS JOIN corte c
             JOIN ultimo_ajuste a ON a.flavor_id = ri.flavor_id AND a.sede = 'gacha'::text
          WHERE (r.status = ANY (ARRAY['confirmada'::text, 'editada'::text])) AND r.created_at >= c.desde AND r.created_at <= a.ajuste_fecha AND COALESCE(r.confirmed_at, r.created_at) > a.ajuste_fecha
          GROUP BY ri.flavor_id
        )
 SELECT sc.flavor_id,
    sc.flavor_name,
    sc.sede,
    sc.quantity_calculated,
        CASE
            WHEN sc.sede = 'principal'::text THEN sc.quantity_calculated - COALESCE(sp.q, 0::bigint) + COALESCE(ac.q, 0::bigint)
            WHEN sc.sede = 'gacha'::text THEN sc.quantity_calculated + COALESCE(lg.q, 0::bigint)
            ELSE sc.quantity_calculated
        END AS quantity_disponible,
        CASE
            WHEN sc.sede = 'gacha'::text THEN COALESCE(ec.q, 0::bigint)
            ELSE 0::bigint
        END AS en_camino
   FROM stock_calculated sc
     LEFT JOIN en_camino ec ON ec.flavor_id = sc.flavor_id
     LEFT JOIN salen_de_principal sp ON sp.flavor_id = sc.flavor_id
     LEFT JOIN ajuste_confirmados ac ON ac.flavor_id = sc.flavor_id
     LEFT JOIN llegan_a_gacha_tarde lg ON lg.flavor_id = sc.flavor_id;
alter view public.stock_disponible set (security_invoker = true);
drop view if exists public.stock_calculado_def;
drop function if exists public.ventas_panel(date);
```
(La app nueva usa `ventas_panel`: si se revierte, también hay que volver a la versión anterior del Panel, que lee `sales_log` directo.)
