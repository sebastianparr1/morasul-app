import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'

export default function Login() {
  const { entrar } = useAuth()
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [ver, setVer] = useState(false)
  const [estado, setEstado] = useState<'idle' | 'loading' | 'error'>('idle')
  const listo = user.length > 0 && pass.length > 0

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (!listo || estado === 'loading') return
    setEstado('loading')
    const ok = await entrar(user, pass)
    if (!ok) setEstado('error')
  }

  return (
    <div className="min-h-full bg-bg">
      <form onSubmit={enviar} className="mx-auto max-w-[420px] px-6 pt-14 pb-8">
        <div className="text-center">
          <img src="/logo.png" alt="Morasul Cream" className="mx-auto h-24 w-24 rounded-[28px]" />
          <h1 className="mt-3.5 font-display text-[30px] font-semibold leading-[1.1]">Morasul Cream</h1>
          <div className="mt-1 text-[15px] font-bold text-ink2">Gestión de helados</div>
        </div>

        <div className="mt-8 rounded-[28px] bg-white p-5">
          <label className="block text-sm font-extrabold text-brand">Usuario</label>
          <input
            type="text" value={user} autoCapitalize="none" autoCorrect="off" autoComplete="username" placeholder="Tu usuario"
            onChange={(e) => { setUser(e.target.value); setEstado('idle') }}
            className="mt-1.5 box-border h-[52px] w-full rounded-2xl border-2 border-lila bg-white px-3.5 text-[17px] font-bold text-ink"
          />
          <label className="mt-4 block text-sm font-extrabold text-brand">Contraseña</label>
          <div className="relative">
            <input
              type={ver ? 'text' : 'password'} value={pass} autoComplete="current-password" placeholder="Tu contraseña"
              onChange={(e) => { setPass(e.target.value); setEstado('idle') }}
              className={`mt-1.5 box-border h-[52px] w-full rounded-2xl border-2 bg-white pl-3.5 pr-[70px] text-[17px] font-bold text-ink ${estado === 'error' ? 'border-[#C93A3A]' : 'border-lila'}`}
            />
            <button type="button" onClick={() => setVer(!ver)} className="absolute right-1.5 top-[12px] flex h-11 items-center px-3 text-sm font-extrabold text-brand">
              {ver ? 'Ocultar' : 'Ver'}
            </button>
          </div>
          {estado === 'error' && (
            <div className="mt-3 rounded-[14px] bg-[#FDE4E4] px-3 py-2.5 text-sm font-extrabold text-[#8A1C1C]">
              Usuario o contraseña incorrectos. Revisa e intenta de nuevo.
            </div>
          )}
          <button
            type="submit" disabled={!listo}
            className={`mt-5 h-14 w-full rounded-[18px] text-[17px] font-extrabold text-white ${listo ? 'bg-brand' : 'bg-[#A9A1CC]'}`}
          >
            {estado === 'loading' ? 'Entrando…' : 'Entrar'}
          </button>
        </div>

        <div className="mt-4 rounded-[20px] bg-brand-soft px-4 py-3.5 text-sm font-bold leading-[1.45] text-[#3A2D70]">
          <b>Solo la primera vez.</b> Tu sesión queda guardada en este celular y no tendrás que volver a entrar.
        </div>
        <div className="mt-3 rounded-[20px] bg-white px-4 py-3.5 text-sm font-bold leading-[1.45] text-ink2">
          <b className="text-ink">En iPhone:</b> primero agrega la web a tu pantalla de inicio, ábrela desde ahí y entra con tu usuario. Así la sesión no se pierde.
        </div>
        <div className="mt-5 text-center text-sm font-bold text-ink2">¿Olvidaste tu contraseña? Pídesela a Sebastián.</div>
      </form>
    </div>
  )
}
