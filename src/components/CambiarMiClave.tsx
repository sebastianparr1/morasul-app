import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthContext'
import { useEnLinea } from '../lib/useEnLinea'
import { Hoja } from './Hoja'

const input = 'mt-1.5 box-border h-[50px] w-full rounded-[14px] border-2 border-lila bg-white px-3.5 text-base font-bold text-ink'

/** Cada persona cambia su propia contraseña con su sesión: pide la actual, la comprueba y luego pone la nueva. */
export default function CambiarMiClave({ onClose }: { onClose: () => void }) {
  const { perfil, session } = useAuth()
  const enLinea = useEnLinea()
  const [actual, setActual] = useState('')
  const [nueva, setNueva] = useState('')
  const [repite, setRepite] = useState('')
  const [ver, setVer] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listo, setListo] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const puede = enLinea && actual.length > 0 && nueva.length >= 8 && nueva.length <= 72 && nueva === repite && nueva !== actual && !enviando

  async function guardar() {
    if (!puede || !perfil) return
    setEnviando(true); setError(null)
    const email = session?.user.email // el de la propia sesión (get_email_by_username solo sirve antes de entrar)
    const ok = email ? await supabase.auth.signInWithPassword({ email, password: actual }) : null
    if (!ok || ok.error) { setEnviando(false); setError('La contraseña actual no es correcta'); return }
    const { error: e } = await supabase.auth.updateUser({ password: nueva })
    setEnviando(false)
    if (e) { setError(e.message); return }
    setListo(true)
  }

  return (
    <Hoja onClose={onClose}>
      <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">Cambiar mi contraseña</h2>
      {listo ? (
        <>
          <div className="mt-3 rounded-2xl bg-ok-bg px-3.5 py-3.5 text-sm font-extrabold text-[#2F5A12]">Listo. Tu contraseña nueva ya funciona. Úsala la próxima vez que entres.</div>
          <button onClick={onClose} className="mt-3.5 h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Cerrar</button>
        </>
      ) : (
        <>
          <div className="mt-3 text-[13px] font-extrabold text-ink2">Contraseña actual</div>
          <input type={ver ? 'text' : 'password'} value={actual} onChange={(e) => setActual(e.target.value)} autoComplete="current-password" className={input} />
          <div className="mt-3 text-[13px] font-extrabold text-ink2">Contraseña nueva (mínimo 8)</div>
          <input type={ver ? 'text' : 'password'} value={nueva} onChange={(e) => setNueva(e.target.value)} autoComplete="new-password" className={input} />
          <div className="mt-3 text-[13px] font-extrabold text-ink2">Repite la contraseña nueva</div>
          <input type={ver ? 'text' : 'password'} value={repite} onChange={(e) => setRepite(e.target.value)} autoComplete="new-password" className={input} />
          <button type="button" onClick={() => setVer(!ver)} className="mt-1 h-11 text-sm font-extrabold text-brand">{ver ? 'Ocultar contraseñas' : 'Ver contraseñas'}</button>
          {repite.length > 0 && nueva !== repite && <div className="text-[13px] font-extrabold text-err-dark">Las dos contraseñas nuevas no coinciden.</div>}
          {!enLinea && <div className="text-[13px] font-extrabold text-warn">Necesitas conexión para cambiarla.</div>}
          {error && <div className="mt-2 rounded-2xl bg-err-bg px-3.5 py-2.5 text-[13px] font-extrabold text-err-dark">{error}</div>}
          <div className="sticky bottom-0 -mx-5 mt-3 flex gap-2.5 bg-white px-5 pb-1 pt-2">
            <button onClick={onClose} className="h-[54px] flex-1 rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Cancelar</button>
            <button onClick={guardar} disabled={!puede} className="h-[54px] flex-[2] rounded-[18px] bg-brand text-base font-extrabold text-white disabled:bg-[#B8B2D0]">{enviando ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </>
      )}
    </Hoja>
  )
}
