-- Eliminar usuarios (solo los llama la Edge Function gestionar-usuarios con la llave de servicio, tras comprobar que quien pide es admin).
-- Solo AGREGA dos funciones; no toca tablas, columnas ni triggers.
--  * eliminar_usuario: borra el perfil, rol, pestañas, alertas leídas y el acceso (auth.users) en UNA transacción. Si el usuario ya tiene
--    movimientos (ventas, producción, gastos, envíos...), la base lo impide por las llaves foráneas: no se borra nada y devuelve ok=false.
--    Para esos casos el acceso se DESACTIVA desde la función (sin borrar el historial).
--  * cerrar_sesiones_usuario: cierra las sesiones abiertas de un usuario (al desactivarlo).
create or replace function public.eliminar_usuario(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare v_tabla text; v_restriccion text;
begin
  if not exists (select 1 from auth.users where id = p_user) then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  delete from public.alertas_leidas where user_id = p_user;
  delete from public.user_tab_permissions where user_id = p_user;
  delete from public.user_roles where user_id = p_user;
  delete from public.profiles where user_id = p_user;
  delete from auth.users where id = p_user;
  return jsonb_build_object('ok', true);
exception when foreign_key_violation then
  get stacked diagnostics v_tabla = table_name, v_restriccion = constraint_name;
  return jsonb_build_object('ok', false, 'motivo', 'movimientos', 'tabla', v_tabla, 'restriccion', v_restriccion);
end $$;

create or replace function public.cerrar_sesiones_usuario(p_user uuid) returns void
language sql security definer set search_path = public, auth as $$
  delete from auth.sessions where user_id = p_user;
$$;

revoke all on function public.eliminar_usuario(uuid) from public, anon, authenticated;
revoke all on function public.cerrar_sesiones_usuario(uuid) from public, anon, authenticated;
grant execute on function public.eliminar_usuario(uuid) to service_role;
grant execute on function public.cerrar_sesiones_usuario(uuid) to service_role;
