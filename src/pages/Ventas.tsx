import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { sedesDe, type Sede } from '../lib/permisos'
import Estado from '../components/Estado'
import Campana from '../components/Campana'
import Vender from './ventas/Vender'
import Historial from './ventas/Historial'

const LLAVE_SEDE = 'morasul-sede-ventas'

export default function Ventas() {
  const { perfil } = useAuth()
  const sedes = sedesDe(perfil!.rol)
  const [sede, setSede] = useState<Sede>(() => {
    const g = localStorage.getItem(LLAVE_SEDE) as Sede | null
    return g && sedes.includes(g) ? g : sedes[sedes.length - 1]
  })
  const [vista, setVista] = useState<'vender' | 'historial'>('vender')
  const [msg, setMsg] = useState('')
  const t = useRef<number>(0)
  useEffect(() => () => window.clearTimeout(t.current), [])
  const aviso = (m: string) => { setMsg(m); window.clearTimeout(t.current); t.current = window.setTimeout(() => setMsg(''), 2200) }

  const elegir = (s: Sede) => { setSede(s); try { localStorage.setItem(LLAVE_SEDE, s) } catch { /* sin almacenamiento */ } }
  const tab = (v: typeof vista, t: string) => (
    <button onClick={() => setVista(v)} className={`h-11 flex-1 rounded-2xl text-[15px] font-extrabold ${vista === v ? 'bg-brand text-white' : 'bg-transparent text-brand'}`}>{t}</button>
  )

  return (
    <div className="pb-[100px]">
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1">
          <div className="text-[13px] font-bold text-ink2">Hola, {perfil!.nombre}</div>
          <h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Ventas</h1>
        </div>
        <Estado />
        <Campana />
      </div>

      {sedes.length > 1 && (
        <div className="mt-3.5 flex gap-1.5 rounded-2xl bg-[#D8DCE8] p-1">
          {sedes.map((s) => (
            <button key={s} onClick={() => elegir(s)} className={`h-11 flex-1 rounded-xl text-sm font-extrabold ${sede === s ? 'bg-white text-brand' : 'bg-transparent text-ink2'}`}>
              {s === 'gacha' ? 'Gacha' : 'Principal'}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3.5 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">
        {tab('vender', 'Vender')}
        {tab('historial', 'Historial')}
      </div>

      {vista === 'vender' ? <Vender key={sede} sede={sede} aviso={aviso} /> : <Historial key={sede} sede={sede} aviso={aviso} />}

      {msg && (
        <div className="fixed inset-x-4 bottom-[176px] z-40 mx-auto max-w-[420px] rounded-2xl bg-ink px-4 py-3 text-center text-[13px] font-extrabold text-white lg:bottom-24">{msg}</div>
      )}
    </div>
  )
}
