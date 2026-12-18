# Revertir la migración 024 (Salarios)

La 024 solo AGREGA: dos filas en `configuracion` y la función `salarios_mes`. No toca ninguna tabla ni dato existente. Para volver atrás:

```sql
drop function if exists public.salarios_mes(date);
delete from public.configuracion where clave in ('salario_produccion_por_helado', 'salario_admin_porcentaje');
```

La app nueva (pestaña Salarios) llama a `salarios_mes`: si se revierte la base, la pestaña mostraría un error; publica también la versión anterior de la app (commit anterior a esta función).

## Cambiar los valores
Solo el admin puede leer o cambiar estas claves (la política `config_read` solo deja leer a los demás las claves `precio_*`, `stock_bajo_umbral` y `dias_alerta_vencimiento`):

```sql
update public.configuracion set valor = '600' where clave = 'salario_produccion_por_helado';
update public.configuracion set valor = '6'   where clave = 'salario_admin_porcentaje';
```
El cambio se aplica a todos los meses al volver a calcular (no hay historial de valores por mes).
