// Morasul Cream: Edge Function "gestionar-usuarios" (Fase 9).
// Crear usuarios, cambiar la contraseña de cualquiera, eliminar y desactivar NUNCA se hace desde el celular: aquí, con la llave de servicio,
// y solo si quien llama es admin (se comprueba en la base con su propia sesión, no con lo que diga el cliente).
// Cada persona cambia su propia contraseña desde la app con su sesión (auth.updateUser), sin pasar por aquí.
//   { accion: 'crear', username, nombre, rol: 'admin'|'production'|'seller'|'observer', clave }
//   { accion: 'cambiar_clave', user_id, clave }
//   { accion: 'listar' }                 → quién está desactivado y su último acceso
//   { accion: 'borrar', user_id }        → solo si NO tiene movimientos (ventas, producción, gastos...): si los tiene, no borra nada
//   { accion: 'desactivar' | 'reactivar', user_id }  → quita o devuelve el acceso sin tocar el historial
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const ROLES = ['admin', 'production', 'seller', 'observer']
const DOMINIO = 'heladeria.local' // mismo dominio de los usuarios que ya existen (get_email_by_username)
const SIN_FIN = '876000h' // ~100 años: así queda "desactivado" hasta que se reactive

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)
  try {
    const url = Deno.env.get('SUPABASE_URL')!, svc = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!
    const auth = req.headers.get('Authorization') ?? ''
    if (!auth.startsWith('Bearer ')) return json({ error: 'No autorizado' }, 401)

    // 1) Quién llama: se valida el JWT y se mira su rol en la base
    const quien = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: { user } } = await quien.auth.getUser()
    if (!user) return json({ error: 'No autorizado' }, 401)
    const admin = createClient(url, svc, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: esAdmin } = await admin.from('user_roles').select('role').eq('user_id', user.id).eq('role', 'admin').maybeSingle()
    if (!esAdmin) return json({ error: 'Solo el admin puede hacer esto' }, 403)

    const body = await req.json().catch(() => ({}))
    const clave = String(body.clave ?? '')
    if (body.accion === 'crear' || body.accion === 'cambiar_clave') {
      if (clave.length < 8 || clave.length > 72) return json({ error: 'La contraseña debe tener entre 8 y 72 caracteres' }, 400)
    }

    if (body.accion === 'crear') {
      const username = String(body.username ?? '').trim().toLowerCase()
      const nombre = String(body.nombre ?? '').trim()
      const rol = String(body.rol ?? '')
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) return json({ error: 'El usuario debe tener de 3 a 30 letras minúsculas, números, punto o guion (sin espacios ni tildes)' }, 400)
      if (nombre.length < 2 || nombre.length > 60) return json({ error: 'Escribe el nombre' }, 400)
      if (!ROLES.includes(rol)) return json({ error: 'Rol inválido' }, 400)
      const { data: ya } = await admin.from('profiles').select('user_id').eq('username', username).maybeSingle()
      if (ya) return json({ error: 'Ese nombre de usuario ya existe' }, 409)

      const { data: creado, error: e1 } = await admin.auth.admin.createUser({ email: `${username}@${DOMINIO}`, password: clave, email_confirm: true })
      if (e1 || !creado.user) return json({ error: e1?.message?.includes('already') ? 'Ese nombre de usuario ya existe' : (e1?.message ?? 'No se pudo crear el usuario') }, 400)
      const id = creado.user.id
      const { error: e2 } = await admin.from('profiles').insert({ user_id: id, username, full_name: nombre })
      const { error: e3 } = e2 ? { error: e2 } : await admin.from('user_roles').insert({ user_id: id, role: rol })
      if (e3) {
        // No dejar un usuario a medias: se deshace
        await admin.from('user_roles').delete().eq('user_id', id)
        await admin.from('profiles').delete().eq('user_id', id)
        await admin.auth.admin.deleteUser(id)
        return json({ error: 'No se pudo terminar de crear el usuario: ' + e3.message }, 500)
      }
      return json({ ok: true, user_id: id, username })
    }

    if (body.accion === 'cambiar_clave') {
      const id = String(body.user_id ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Usuario inválido' }, 400)
      const { data: existe } = await admin.from('profiles').select('user_id').eq('user_id', id).maybeSingle()
      if (!existe) return json({ error: 'No existe ese usuario' }, 404)
      const { error } = await admin.auth.admin.updateUserById(id, { password: clave })
      if (error) return json({ error: error.message }, 400)
      return json({ ok: true })
    }

    if (body.accion === 'listar') {
      const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 })
      if (error) return json({ error: error.message }, 500)
      const ahora = Date.now()
      return json({ usuarios: (data.users ?? []).map((u) => ({ user_id: u.id, desactivado: !!u.banned_until && new Date(u.banned_until).getTime() > ahora, ultimo_acceso: u.last_sign_in_at ?? null })) })
    }

    if (body.accion === 'borrar' || body.accion === 'desactivar' || body.accion === 'reactivar') {
      const id = String(body.user_id ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Usuario inválido' }, 400)
      const { data: existe } = await admin.from('profiles').select('user_id').eq('user_id', id).maybeSingle()
      if (!existe) return json({ error: 'No existe ese usuario' }, 404)
      if (body.accion !== 'reactivar') {
        if (id === user.id) return json({ error: body.accion === 'borrar' ? 'No puedes eliminarte a ti mismo' : 'No puedes desactivarte a ti mismo' }, 400)
        // Siempre debe quedar al menos un admin
        const { data: admins } = await admin.from('user_roles').select('user_id').eq('role', 'admin')
        const esAdminElObjetivo = (admins ?? []).some((a) => a.user_id === id)
        if (esAdminElObjetivo && (admins ?? []).length <= 1) return json({ error: 'Es el único admin: no se puede quitar' }, 400)
      }

      if (body.accion === 'borrar') {
        const { data, error } = await admin.rpc('eliminar_usuario', { p_user: id })
        if (error) return json({ error: 'No se pudo eliminar: ' + error.message }, 500)
        if (data?.ok !== true) {
          if (data?.motivo === 'movimientos') return json({ error: 'Ya tiene movimientos registrados (ventas, producción, gastos...). Eliminarlo borraría el historial; puedes desactivar su acceso.', motivo: 'movimientos' }, 409)
          return json({ error: 'No se pudo eliminar (' + (data?.motivo ?? 'sin detalle') + ')' }, 400)
        }
        return json({ ok: true })
      }

      const desactivar = body.accion === 'desactivar'
      const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: desactivar ? SIN_FIN : 'none' })
      if (error) return json({ error: error.message }, 400)
      if (desactivar) await admin.rpc('cerrar_sesiones_usuario', { p_user: id })
      return json({ ok: true })
    }

    return json({ error: 'Acción desconocida' }, 400)
  } catch (e) {
    return json({ error: (e as Error).message }, 500)
  }
})
