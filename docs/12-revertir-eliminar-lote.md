# Revertir: eliminar lote sin rastro (migración 019)

La migración reemplaza la función `eliminar_lote(uuid)`. La nueva borra el lote y todo lo que lo nombra (producción, retiro, insumos) sin dejar registro;
solo admin y Producción (sus lotes), hasta 24 horas, y solo si nadie movió ese sabor en Principal desde que se registró.

**Ojo:** un lote eliminado NO se puede recuperar con este SQL (no queda ninguna fila). Esto solo vuelve a poner la función antigua.

## SQL exacto para volver a la función anterior
```sql
create or replace function public.eliminar_lote(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare l public.lotes;
begin
  if not has_role(auth.uid(),'admin') then raise exception 'Solo el administrador puede eliminar lotes'; end if;
  select * into l from lotes where id = p_id for update;
  if l.id is null then raise exception 'Lote no encontrado'; end if;
  if exists (select 1 from lote_despachos where lote_id = p_id) then
    raise exception 'El lote tiene despachos; use "Retirar" en lugar de eliminar';
  end if;
  delete from lotes where id = p_id;
  if l.production_log_id is not null then delete from production_log where id = l.production_log_id; end if;
end $$;
```
(La anterior fallaba con los lotes creados por `crear_tanda` por la llave `lotes_cliente_lote_id_fkey`, y la app no la usaba.)

Para quitar la función sin reemplazarla: `drop function if exists public.eliminar_lote(uuid);`
