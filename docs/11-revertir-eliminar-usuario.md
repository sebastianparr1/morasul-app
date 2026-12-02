# Revertir: eliminar usuarios (migración 018)

Agrega dos funciones que solo ejecuta la llave de servicio (la Edge Function `gestionar-usuarios`). No cambia datos ni permisos de otras tablas.

```sql
drop function if exists public.eliminar_usuario(uuid);
drop function if exists public.cerrar_sesiones_usuario(uuid);
```
