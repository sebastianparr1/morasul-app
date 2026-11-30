import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { queryClient } from '../lib/queryClient'
import { seccionesPermitidas, type Rol, type Seccion } from '../lib/permisos'

export interface Perfil {
  userId: string
  username: string
  nombre: string
  rol: Rol
  permitidas: Set<Seccion>
}

interface Ctx {
  cargando: boolean
  session: Session | null
  perfil: Perfil | null
  error: string | null
  entrar: (usuario: string, clave: string) => Promise<boolean>
  salir: () => Promise<void>
}

const AuthCtx = createContext<Ctx>(null!)
export const useAuth = () => useContext(AuthCtx)

async function cargarPerfil(userId: string): Promise<Perfil> {
  const [p, r, t] = await Promise.all([
    supabase.from('profiles').select('username, full_name').eq('user_id', userId).maybeSingle(),
    supabase.from('user_roles').select('role').eq('user_id', userId).limit(1).maybeSingle(),
    supabase.from('user_tab_permissions').select('tab_key, enabled').eq('user_id', userId),
  ])
  if (p.error || r.error || !r.data) throw new Error('No se pudo leer tu perfil')
  const rol = r.data.role as Rol
  const over: Record<string, boolean> = {}
  for (const x of t.data ?? []) over[x.tab_key] = x.enabled
  const nombre = p.data?.full_name || p.data?.username || 'Usuario'
  return { userId, username: p.data?.username ?? '', nombre, rol, permitidas: seccionesPermitidas(rol, over) }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [cargando, setCargando] = useState(true)
  const [session, setSession] = useState<Session | null>(null)
  const [perfil, setPerfil] = useState<Perfil | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function aplicar(s: Session | null) {
    setSession(s)
    if (!s) { setPerfil(null); return }
    try {
      setPerfil(await cargarPerfil(s.user.id))
      setError(null)
    } catch (e) {
      // Sin señal: se usa el perfil guardado en el celular
      const guardado = localStorage.getItem('morasul-perfil')
      if (guardado) {
        const g = JSON.parse(guardado)
        if (g.userId === s.user.id) { setPerfil({ ...g, permitidas: new Set(g.permitidas) }); return }
      }
      setError((e as Error).message)
    }
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => aplicar(data.session).finally(() => setCargando(false)))
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, s) => {
      // Diferido: no se llama a Supabase dentro del callback
      setTimeout(() => { aplicar(s) }, 0)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (perfil) localStorage.setItem('morasul-perfil', JSON.stringify({ ...perfil, permitidas: [...perfil.permitidas] }))
  }, [perfil])

  async function entrar(usuario: string, clave: string) {
    const { data: email, error: e1 } = await supabase.rpc('get_email_by_username', { _username: usuario.trim() })
    if (e1 || !email) return false
    const { error: e2 } = await supabase.auth.signInWithPassword({ email, password: clave })
    return !e2
  }

  async function salir() {
    localStorage.removeItem('morasul-perfil')
    // Lo guardado en el celular era de esta persona: la siguiente no debe verlo
    queryClient.clear()
    localStorage.removeItem('morasul-cache')
    await supabase.auth.signOut()
  }

  return <AuthCtx.Provider value={{ cargando, session, perfil, error, entrar, salir }}>{children}</AuthCtx.Provider>
}
