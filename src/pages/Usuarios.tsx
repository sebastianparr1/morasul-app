import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthContext'
import { CLAVE_TAB, MAS, NAV_BASE, sedesDe, type Rol, type Seccion } from '../lib/permisos'
import { CATALOGO, NOMBRE_NAV } from '../components/Icono'
import { Cerrar, Hoja } from '../components/Hoja'
import { useEnLinea } from '../lib/useEnLinea'
import Estado from '../components/Estado'

const ROLES: Record<Rol, { label: string; bg: string; fg: string; help: string }> = {
  admin: { label: 'Admin', bg: '#4A388E', fg: '#FFFFFF', help: 'Ve todo, corrige y administra usuarios.' },
  production: { label: 'Producción', bg: '#DDF0C2', fg: '#2F5A12', help: 'Vende y registra producción, envíos, gastos y conteo en Principal.' },
  seller: { label: 'Ventas', bg: '#FFE3B8', fg: '#7A4A00', help: 'Abre en Ventas. Confirma lo que llega a Gacha.' },
  observer: { label: 'Observador', bg: '#D6E4F7', fg: '#1F4A80', help: 'Solo mira el stock por sabor. No puede registrar nada.' },
}
const ORDEN: Rol[] = ['admin', 'production', 'seller', 'observer']
const SUB: Record<string, string> = {
  panel: 'Stock, ventas del día y alertas', ventas: 'Registrar ventas y cobrar', produccion: 'Registrar producción y ver lotes', envios: 'Mandar y confirmar recepciones',
}
const sedeTexto = (r: Rol) => (sedesDe(r).length === 2 ? 'Ambas sedes' : sedesDe(r)[0] === 'gacha' ? 'Gacha' : 'Principal')
const etiqueta = (s: Seccion) => NOMBRE_NAV[s] ?? CATALOGO[s]?.titulo ?? s
const sugerir = (nombre: string) => nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, '').trim().split(/\s+/).slice(0, 2).join('.')

/** `ocultas` es una LISTA (no un Set): la caché de consultas se guarda en el celular como JSON y un Set no sobrevive a eso (queda {}). */
interface Fila { user_id: string; username: string; full_name: string; rol: Rol; ocultas: string[]; /** sin acceso (desactivado) pero con su historial intacto */ desactivado?: boolean }
/** Por si en el celular quedó una caché con otro formato: solo una lista cuenta como lista de pestañas ocultas */
const estaOculta = (u: Fila, tecla: string) => Array.isArray(u.ocultas) && u.ocultas.includes(tecla)

async function mensajeError(e: unknown): Promise<string> {
  try { const j = await (e as { context?: Response }).context?.json?.(); if (j?.error) return String(j.error) } catch { /* sin cuerpo */ }
  return (e as Error)?.message ?? 'Algo salió mal'
}

export default function Usuarios() {
  const { perfil } = useAuth()
  const enLinea = useEnLinea()
  const qc = useQueryClient()
  const [selId, setSelId] = useState<string | null>(null)
  const [nuevo, setNuevo] = useState(false)
  const [clave, setClave] = useState<string | null>(null) // user_id cuya clave se cambia
  const [eliminar, setEliminar] = useState<string | null>(null) // user_id que se está por eliminar
  const [trabajando, setTrabajando] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const aviso = (t: string) => { setMsg(t); setTimeout(() => setMsg(null), 2600) }

  const lista = useQuery({
    queryKey: ['usuarios'],
    queryFn: async () => {
      const [p, r, t] = await Promise.all([
        supabase.from('profiles').select('user_id, username, full_name').order('full_name'),
        supabase.from('user_roles').select('user_id, role'),
        supabase.from('user_tab_permissions').select('user_id, tab_key, enabled'),
      ])
      if (p.error || r.error || t.error) throw new Error((p.error ?? r.error ?? t.error)!.message)
      const estados = await supabase.functions.invoke('gestionar-usuarios', { body: { accion: 'listar' } })
        .then((x) => (x.error ? null : ((x.data as { usuarios?: { user_id: string; desactivado: boolean }[] })?.usuarios ?? null))).catch(() => null)
      const apagados = new Set((estados ?? []).filter((x) => x.desactivado).map((x) => x.user_id)) // solo aquí dentro: lo que se guarda es un boolean por usuario
      return (p.data ?? []).map((x): Fila => ({
        user_id: x.user_id, username: x.username, full_name: x.full_name, desactivado: apagados.has(x.user_id),
        rol: (r.data?.find((y) => y.user_id === x.user_id)?.role ?? 'seller') as Rol,
        ocultas: (t.data ?? []).filter((y) => y.user_id === x.user_id && y.enabled === false).map((y) => y.tab_key),
      }))
    },
  })
  const filas = lista.data ?? []
  const sel = filas.find((u) => u.user_id === selId) ?? null
  const yo = sel?.user_id === perfil?.userId

  // Salarios es fijo del admin: no se puede dar ni quitar desde aquí
  const secciones = (rol: Rol) => [...new Set<Seccion>([...NAV_BASE[rol], ...MAS[rol]])].filter((s) => s !== 'salarios')
  const personalizado = (u: Fila) => secciones(u.rol).some((s) => estaOculta(u, CLAVE_TAB[s] ?? ''))
  const cuantas = (u: Fila) => secciones(u.rol).filter((s) => !estaOculta(u, CLAVE_TAB[s] ?? '') || s === 'panel').length

  /** Desactivar o reactivar el acceso: no toca el historial. */
  async function cambiarAcceso(u: Fila, accion: 'desactivar' | 'reactivar') {
    setTrabajando(true)
    const { error } = await supabase.functions.invoke('gestionar-usuarios', { body: { accion, user_id: u.user_id } })
    setTrabajando(false)
    if (error) { aviso(await mensajeError(error)); return false }
    void qc.invalidateQueries({ queryKey: ['usuarios'] }) // sin esperar: la hoja se cierra al instante
    aviso(accion === 'desactivar' ? `${u.full_name.trim()} ya no puede entrar. Su historial se conserva.` : `${u.full_name.trim()} puede volver a entrar.`)
    return true
  }

  async function cambiarRol(u: Fila, rol: Rol) {
    if (u.rol === rol) return
    if (u.user_id === perfil?.userId) { aviso('No puedes cambiar tu propio rol (te quedarías sin acceso de admin)'); return }
    const { error } = await supabase.from('user_roles').update({ role: rol }).eq('user_id', u.user_id)
    if (error) { aviso('No se pudo cambiar el rol: ' + error.message); return }
    await supabase.from('user_tab_permissions').delete().eq('user_id', u.user_id) // un rol nuevo empieza con sus pestañas de fábrica
    await qc.invalidateQueries({ queryKey: ['usuarios'] })
    aviso('Rol cambiado. La persona lo verá al volver a entrar.')
  }
  async function alternar(u: Fila, s: Seccion) {
    const k = CLAVE_TAB[s]; if (!k) return
    if (s === 'panel') { aviso('El Panel lo ve todo el mundo'); return }
    if (u.rol === 'observer') { aviso('El Observador solo ve el Panel'); return }
    if (u.user_id === perfil?.userId && s === 'usuarios') { aviso('No te quites Usuarios: te quedarías sin poder arreglarlo'); return }
    const oculta = estaOculta(u, k)
    const { error } = oculta
      ? await supabase.from('user_tab_permissions').delete().eq('user_id', u.user_id).eq('tab_key', k)
      : await supabase.from('user_tab_permissions').upsert({ user_id: u.user_id, tab_key: k, enabled: false }, { onConflict: 'user_id,tab_key' })
    if (error) { aviso('No se pudo guardar: ' + error.message); return }
    await qc.invalidateQueries({ queryKey: ['usuarios'] })
  }

  return (
    <div className="pb-[120px]">
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1"><div className="text-[13px] font-bold text-ink2">Quién entra y qué ve</div><h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Usuarios</h1></div>
        <Estado />
      </div>
      <div className="mt-3.5 rounded-[20px] bg-[#CDC6E4] px-3.5 py-3 text-[13px] font-extrabold leading-[1.4] text-[#3B3066]">Cada rol trae sus pestañas. Puedes apagar pestañas sueltas para una persona. Lo que cada rol puede hacer lo decide la base de datos, no solo estos botones.</div>

      {lista.isPending && <div className="mt-3 h-40 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {lista.isError && <div className="mt-3 rounded-[18px] bg-err-bg px-3.5 py-3 text-sm font-extrabold text-err-dark">No se pudo cargar: {(lista.error as Error).message}</div>}
      {filas.map((u) => {
        const r = ROLES[u.rol]
        return (
          <button key={u.user_id} onClick={() => setSelId(u.user_id)} className={`mt-2.5 flex w-full items-center gap-3 rounded-[22px] bg-white p-3.5 text-left ${u.desactivado ? 'opacity-70' : ''}`}>
            <div className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl font-display text-[22px] font-semibold" style={{ background: r.bg, color: r.fg }}>{u.full_name.trim().charAt(0).toUpperCase()}</div>
            <div className="min-w-0 flex-1">
              <div className="font-display text-[17px] font-semibold leading-[1.15]">{u.full_name.trim()}</div>
              <div className="text-[13px] font-bold text-ink2">{u.username} · {sedeTexto(u.rol)}</div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <span className="rounded-full px-2.5 py-0.5 text-[13px] font-extrabold" style={{ background: r.bg, color: r.fg }}>{r.label}</span>
                {personalizado(u) && <span className="rounded-full bg-[#FFF1D6] px-2.5 py-0.5 text-[13px] font-extrabold text-[#7A4A00]">Personalizado</span>}
                {u.user_id === perfil?.userId && <span className="rounded-full bg-[#E8E4F6] px-2.5 py-0.5 text-[13px] font-extrabold text-brand">Tú</span>}
                {u.desactivado && <span className="rounded-full bg-err-bg px-2.5 py-0.5 text-[13px] font-extrabold text-err-dark">Desactivado</span>}
              </div>
            </div>
            <div className="text-right font-display text-[13px] font-semibold text-ink2">{cuantas(u)}<div className="font-sans text-[13px] font-bold">pestañas</div></div>
          </button>
        )
      })}

      <div className="fixed inset-x-0 bottom-[84px] z-10 rounded-t-[28px] bg-white px-4 pb-3 pt-3.5 shadow-[0_-4px_20px_rgba(43,33,82,0.1)] lg:bottom-0 lg:left-[250px]">
        <button onClick={() => setNuevo(true)} disabled={!enLinea} className="h-[60px] w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white disabled:bg-[#B8B2D0]">{enLinea ? 'Nuevo usuario' : 'Sin señal: no se puede crear'}</button>
      </div>

      {sel && (
        <Hoja onClose={() => setSelId(null)}>
          <div className="mt-3.5 flex items-center gap-3">
            <div className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-2xl font-display text-2xl font-semibold" style={{ background: ROLES[sel.rol].bg, color: ROLES[sel.rol].fg }}>{sel.full_name.trim().charAt(0).toUpperCase()}</div>
            <div className="min-w-0 flex-1"><h2 className="m-0 font-display text-[21px] font-semibold leading-[1.1]">{sel.full_name.trim()}</h2><div className="text-[13px] font-bold text-ink2">{sel.username} · {sedeTexto(sel.rol)}</div></div>
            <Cerrar onClose={() => setSelId(null)} />
          </div>

          <div className="mt-3.5 text-[13px] font-extrabold text-ink2">Rol</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {ORDEN.map((k) => <button key={k} onClick={() => cambiarRol(sel, k)} disabled={!enLinea} className="h-11 rounded-full px-4 text-sm font-extrabold" style={{ background: sel.rol === k ? ROLES[k].bg : '#E8E4F6', color: sel.rol === k ? ROLES[k].fg : '#4A388E' }}>{ROLES[k].label}</button>)}
          </div>
          <div className="mt-1.5 text-[13px] font-bold text-ink2">{ROLES[sel.rol].help}</div>

          <div className="mt-3.5 text-[13px] font-extrabold text-ink2">Pestañas que ve</div>
          <div className="mt-2 rounded-[20px] bg-bg px-3.5 py-1">
            {secciones(sel.rol).map((s) => {
              const on = s === 'panel' || !estaOculta(sel, CLAVE_TAB[s] ?? '')
              const bloqueada = sel.rol === 'observer' || s === 'panel'
              return (
                <button key={s} onClick={() => alternar(sel, s)} disabled={!enLinea} className={`flex min-h-[52px] w-full items-center justify-between border-t border-[#D8DCE8] py-2 text-left first:border-t-0 ${bloqueada ? 'opacity-50' : ''}`}>
                  <div><div className="text-sm font-extrabold">{etiqueta(s)}</div><div className="text-[13px] font-bold text-ink2">{SUB[s] ?? CATALOGO[s]?.sub ?? ''}</div></div>
                  <div className="relative h-[30px] w-[50px] flex-none rounded-full" style={{ background: on ? '#4A388E' : '#B8B2D0' }}><div className="absolute top-[3px] h-6 w-6 rounded-full bg-white shadow" style={{ left: on ? 23 : 3 }} /></div>
                </button>
              )
            })}
          </div>
          <div className="mt-1.5 text-[13px] font-bold text-ink2">Apagar una pestaña solo la oculta; no da permisos nuevos. Los cambios los ve la persona al volver a entrar.</div>

          {!yo && <button onClick={() => setClave(sel.user_id)} disabled={!enLinea} className="mt-3.5 h-[52px] w-full rounded-2xl border-2 border-brand bg-white text-[15px] font-extrabold text-brand disabled:opacity-50">Cambiar la contraseña de {sel.full_name.trim()}</button>}
          {yo && <div className="mt-3.5 rounded-2xl bg-bg px-3.5 py-3 text-[13px] font-bold text-ink2">Tu propia contraseña la cambias en Más &gt; Cambiar mi contraseña.</div>}
          {sel.desactivado && <div className="mt-3.5 rounded-2xl bg-err-bg px-3.5 py-3 text-[13px] font-extrabold leading-[1.4] text-err-dark">Acceso desactivado: {sel.full_name.trim()} no puede entrar. Lo que registró sigue en el historial.</div>}
          {!yo && (
            <>
              <button onClick={() => void cambiarAcceso(sel, sel.desactivado ? 'reactivar' : 'desactivar')} disabled={!enLinea || trabajando} className="mt-2.5 h-[52px] w-full rounded-2xl border-2 border-brand bg-white text-[15px] font-extrabold text-brand disabled:opacity-50">{sel.desactivado ? 'Reactivar su acceso' : 'Desactivar su acceso'}</button>
              <button onClick={() => setEliminar(sel.user_id)} disabled={!enLinea} className="mt-2.5 h-[52px] w-full rounded-2xl border-2 border-[#C0392B] bg-white text-[15px] font-extrabold text-[#C0392B] disabled:opacity-50">Eliminar este usuario</button>
            </>
          )}
          <button onClick={() => setSelId(null)} className="mt-3 h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Listo</button>
        </Hoja>
      )}

      {nuevo && <NuevoUsuario onClose={() => setNuevo(false)} onCreado={async (n) => { setNuevo(false); await qc.invalidateQueries({ queryKey: ['usuarios'] }); aviso(`Usuario creado: ${n}`) }} />}
      {eliminar && (() => { const u = filas.find((x) => x.user_id === eliminar); return u ? <EliminarUsuario key={u.user_id} u={u} onClose={() => setEliminar(null)} onDesactivar={async () => { if (await cambiarAcceso(u, 'desactivar')) { setEliminar(null); setSelId(null) } }} onEliminado={async () => { setEliminar(null); setSelId(null); void qc.invalidateQueries({ queryKey: ['usuarios'] }); aviso(`${u.full_name.trim()} fue eliminado.`) }} /> : null })()}
      {clave && <ClaveOtro userId={clave} nombre={filas.find((u) => u.user_id === clave)?.full_name.trim() ?? ''} onClose={() => setClave(null)} onListo={() => { setClave(null); aviso('Contraseña cambiada. Dásela en persona.') }} />}
      {msg && <div className="fixed bottom-[186px] left-4 right-4 z-40 mx-auto max-w-[448px] rounded-2xl bg-[#2B2152] px-4 py-3 text-center text-[13px] font-extrabold text-white lg:bottom-24">{msg}</div>}
    </div>
  )
}

const input = 'mt-1.5 box-border h-[50px] w-full rounded-[14px] border-2 border-lila bg-white px-3.5 text-base font-bold text-ink'

function NuevoUsuario({ onClose, onCreado }: { onClose: () => void; onCreado: (n: string) => void }) {
  const [nombre, setNombre] = useState('')
  const [usuario, setUsuario] = useState('')
  const [tocoUsuario, setToco] = useState(false)
  const [rol, setRol] = useState<Rol>('seller')
  const [clave, setClave] = useState('')
  const [ver, setVer] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const user = tocoUsuario ? usuario : sugerir(nombre)
  const faltas = [
    nombre.trim().length > 1 ? null : 'escribe el nombre',
    /^[a-z0-9._-]{3,30}$/.test(user) ? null : 'el nombre de usuario necesita de 3 a 30 letras minúsculas, números, punto o guion',
    clave.length >= 8 ? null : `la contraseña necesita 8 o más caracteres (llevas ${clave.length})`,
  ].filter((x): x is string => !!x)
  const listo = faltas.length === 0 && !enviando

  async function crear() {
    if (faltas.length > 0) { setError('Para crear el usuario: ' + faltas.join('; ') + '.'); return }
    if (enviando) return
    setEnviando(true); setError(null)
    const { error: e } = await supabase.functions.invoke('gestionar-usuarios', { body: { accion: 'crear', username: user, nombre: nombre.trim(), rol, clave } })
    setEnviando(false)
    if (e) { setError(await mensajeError(e)); return }
    onCreado(nombre.trim())
  }

  return (
    <Hoja onClose={onClose}>
      <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">Nuevo usuario</h2>
      <div className="mt-3 text-[13px] font-extrabold text-ink2">Nombre</div>
      <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Julián" maxLength={60} className={input} />
      <div className="mt-3 text-[13px] font-extrabold text-ink2">Nombre de usuario (para entrar)</div>
      <input value={user} onChange={(e) => { setToco(true); setUsuario(e.target.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9._-]/g, '')) }} autoCapitalize="none" autoCorrect="off" placeholder="nombre.apellido" maxLength={30} className={input} />
      <div className="mt-3 text-[13px] font-extrabold text-ink2">Rol</div>
      <div className="mt-2 flex flex-wrap gap-2">
        {ORDEN.map((k) => <button key={k} onClick={() => setRol(k)} className="h-11 rounded-full px-4 text-sm font-extrabold" style={{ background: rol === k ? ROLES[k].bg : '#E8E4F6', color: rol === k ? ROLES[k].fg : '#4A388E' }}>{ROLES[k].label}</button>)}
      </div>
      <div className="mt-1.5 text-[13px] font-bold text-ink2">{ROLES[rol].help} Sede: {sedeTexto(rol)}.</div>
      <div className="mt-3 text-[13px] font-extrabold text-ink2">Contraseña temporal (mínimo 8)</div>
      <div className="relative">
        <input type={ver ? 'text' : 'password'} value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" className={`${input} pr-[76px]`} />
        <button type="button" onClick={() => setVer(!ver)} className="absolute right-1 top-[7px] flex h-11 items-center px-3 text-sm font-extrabold text-brand">{ver ? 'Ocultar' : 'Ver'}</button>
      </div>
      <div className="mt-1.5 text-[13px] font-bold" style={{ color: clave.length >= 8 ? '#2F5A12' : '#5B5280' }}>{clave.length >= 8 ? `${clave.length} caracteres: está bien.` : `${clave.length} de 8 caracteres como mínimo.`} Se la das tú en persona; luego cada quien la cambia en Más.</div>
      {error && <div className="mt-2.5 rounded-2xl bg-err-bg px-3.5 py-2.5 text-[13px] font-extrabold text-err-dark">{error}</div>}
      <div className="sticky bottom-0 -mx-5 mt-3.5 flex gap-2.5 bg-white px-5 pb-1 pt-2">
        <button onClick={onClose} className="h-[54px] flex-1 rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Cancelar</button>
        <button onClick={crear} disabled={enviando} className={`h-[54px] flex-[2] rounded-[18px] text-base font-extrabold text-white ${listo ? 'bg-brand' : 'bg-[#8E86B5]'}`}>{enviando ? 'Creando…' : 'Crear usuario'}</button>
      </div>
    </Hoja>
  )
}

function ClaveOtro({ userId, nombre, onClose, onListo }: { userId: string; nombre: string; onClose: () => void; onListo: () => void }) {
  const [clave, setClave] = useState('')
  const [ver, setVer] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  async function guardar() {
    if (clave.length < 8 || enviando) return
    setEnviando(true); setError(null)
    const { error: e } = await supabase.functions.invoke('gestionar-usuarios', { body: { accion: 'cambiar_clave', user_id: userId, clave } })
    setEnviando(false)
    if (e) { setError(await mensajeError(e)); return }
    onListo()
  }
  return (
    <Hoja onClose={onClose}>
      <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">Nueva contraseña de {nombre}</h2>
      <div className="mt-3 text-[13px] font-extrabold text-ink2">Contraseña nueva (mínimo 8)</div>
      <div className="relative">
        <input type={ver ? 'text' : 'password'} value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" className={`${input} pr-[76px]`} />
        <button type="button" onClick={() => setVer(!ver)} className="absolute right-1 top-[7px] flex h-11 items-center px-3 text-sm font-extrabold text-brand">{ver ? 'Ocultar' : 'Ver'}</button>
      </div>
      <div className="mt-1.5 text-[13px] font-bold text-ink2">La sesión que ya tenga abierta sigue hasta que salga; la próxima vez entra con la nueva.</div>
      {error && <div className="mt-2.5 rounded-2xl bg-err-bg px-3.5 py-2.5 text-[13px] font-extrabold text-err-dark">{error}</div>}
      <div className="sticky bottom-0 -mx-5 mt-3.5 flex gap-2.5 bg-white px-5 pb-1 pt-2">
        <button onClick={onClose} className="h-[54px] flex-1 rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Cancelar</button>
        <button onClick={guardar} disabled={clave.length < 8 || enviando} className="h-[54px] flex-[2] rounded-[18px] bg-brand text-base font-extrabold text-white disabled:bg-[#B8B2D0]">{enviando ? 'Guardando…' : 'Cambiar contraseña'}</button>
      </div>
    </Hoja>
  )
}

/** Eliminar: solo si no tiene movimientos. Si los tiene, la base no borra nada y se ofrece desactivar su acceso. */
function EliminarUsuario({ u, onClose, onDesactivar, onEliminado }: { u: Fila; onClose: () => void; onDesactivar: () => Promise<void>; onEliminado: () => Promise<void> }) {
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conMovimientos, setConMovimientos] = useState(false)
  async function eliminar() {
    if (enviando) return
    setEnviando(true); setError(null)
    const { error: e } = await supabase.functions.invoke('gestionar-usuarios', { body: { accion: 'borrar', user_id: u.user_id } })
    setEnviando(false)
    if (!e) { await onEliminado(); return }
    const cuerpo = await (e as { context?: Response }).context?.clone?.().json?.().catch(() => null)
    setConMovimientos(cuerpo?.motivo === 'movimientos')
    setError(await mensajeError(e))
  }
  return (
    <Hoja onClose={onClose}>
      <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">Eliminar a {u.full_name.trim()}</h2>
      <div className="mt-2 text-[15px] font-bold leading-[1.45] text-ink2">
        Se borra su usuario ({u.username}) y su acceso. No se puede deshacer. Solo se puede eliminar a alguien que <b className="text-ink">no haya registrado nada</b>: si ya hizo ventas, producción, gastos o envíos, eliminarlo borraría el historial, y lo correcto es desactivar su acceso.
      </div>
      {error && <div role="alert" className="mt-3 rounded-2xl bg-err-bg px-3.5 py-3 text-[13px] font-extrabold leading-[1.4] text-err-dark">{error}</div>}
      {conMovimientos && <button onClick={() => void onDesactivar()} className="mt-3 h-14 w-full rounded-[20px] bg-brand text-[16px] font-extrabold text-white">Desactivar su acceso en vez de eliminar</button>}
      <div className="mt-3.5 flex gap-2.5">
        <button onClick={onClose} className="h-[54px] flex-1 rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Cancelar</button>
        {!conMovimientos && <button onClick={eliminar} disabled={enviando} className={`h-[54px] flex-[2] rounded-[18px] text-base font-extrabold text-white ${enviando ? 'bg-[#B8B2D0]' : 'bg-[#C0392B]'}`}>{enviando ? 'Eliminando…' : 'Eliminar usuario'}</button>}
      </div>
    </Hoja>
  )
}
