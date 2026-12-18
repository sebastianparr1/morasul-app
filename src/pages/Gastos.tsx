import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import Estado from '../components/Estado'
import Campana from '../components/Campana'
import Registrar from './gastos/Registrar'
import Resumen from './gastos/Resumen'

export default function Gastos() {
  const { perfil } = useAuth()
  const [params, setParams] = useSearchParams()
  const p = params.get('mes')
  const mes = perfil!.rol === 'admin' && p && /^d{4}-d{2}-01$/.test(p) ? p : undefined // viene de Salarios: historial de ese mes
  const [vista, setVista] = useState<'registrar' | 'historial'>(mes ? 'historial' : 'registrar')
  const [msg, setMsg] = useState('')
  const t = useRef(0)
  useEffect(() => () => window.clearTimeout(t.current), [])
  const aviso = (m: string) => { setMsg(m); window.clearTimeout(t.current); t.current = window.setTimeout(() => setMsg(''), 2200) }

  const tab = (v: typeof vista, txt: string) => (
    <button onClick={() => setVista(v)} className={`h-11 flex-1 rounded-2xl text-[15px] font-extrabold ${vista === v ? 'bg-brand text-white' : 'bg-transparent text-brand'}`}>{txt}</button>
  )

  return (
    <div>
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1">
          <div className="text-[13px] font-bold text-ink2">Registra: {perfil!.nombre}</div>
          <h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Gastos</h1>
        </div>
        <Estado />
        <Campana />
      </div>
      <div className="mt-4 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">{tab('registrar', 'Registrar')}{tab('historial', 'Historial')}</div>

      {vista === 'registrar' ? <Registrar aviso={aviso} verResumen={() => setVista('historial')} /> : <Resumen aviso={aviso} mes={mes} onQuitarMes={() => setParams({}, { replace: true })} />}

      {msg && <div className="fixed inset-x-4 bottom-[176px] z-40 mx-auto max-w-[420px] rounded-2xl bg-ink px-4 py-3 text-center text-[13px] font-extrabold text-white lg:bottom-24">{msg}</div>}
    </div>
  )
}
