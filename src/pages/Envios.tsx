import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useEnviosPendientes } from '../lib/datos'
import { useCola } from '../lib/cola'
import Estado from '../components/Estado'
import Campana from '../components/Campana'
import Enviar from './envios/Enviar'
import PorConfirmar from './envios/PorConfirmar'
import HistorialEnvios from './envios/HistorialEnvios'

type Vista = 'enviar' | 'pend' | 'hist'

export default function Envios() {
  const { perfil } = useAuth()
  const [params] = useSearchParams()
  // Crean envíos: Producción y admin. Confirman: Venta y admin. Todos ven pendientes e historial.
  const puedeEnviar = perfil!.rol === 'admin' || perfil!.rol === 'production'
  const ver = params.get('ver')
  const [vista, setVista] = useState<Vista>(ver === 'historial' ? 'hist' : ver === 'pend' ? 'pend' : puedeEnviar ? 'enviar' : 'pend')
  const pendientes = useEnviosPendientes()
  const { items } = useCola()
  const yaConfirmados = new Set(items.flatMap((i) => (i.tipo === 'confirmacion' ? [i.receptionId] : [])))
  const cuenta = (pendientes.data ?? []).filter((e) => !yaConfirmados.has(e.id)).length

  const [msg, setMsg] = useState('')
  const t = useRef(0)
  useEffect(() => () => window.clearTimeout(t.current), [])
  const aviso = (m: string) => { setMsg(m); window.clearTimeout(t.current); t.current = window.setTimeout(() => setMsg(''), 2200) }

  const tab = (v: Vista, txt: string, extra?: React.ReactNode, flex = 1) => (
    <button onClick={() => setVista(v)} style={{ flex }} className={`h-11 rounded-2xl text-sm font-extrabold ${vista === v ? 'bg-brand text-white' : 'bg-transparent text-brand'}`}>{txt}{extra}</button>
  )

  return (
    <div>
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1">
          <div className="text-[13px] font-bold text-ink2">Principal → Gacha</div>
          <h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Envíos</h1>
        </div>
        <Estado />
        <Campana />
      </div>

      <div className="mt-4 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">
        {puedeEnviar && tab('enviar', 'Enviar')}
        {tab('pend', 'Por confirmar', cuenta > 0 ? <span className="ml-1.5 rounded-full bg-[#E8A317] px-[7px] py-px text-[13px] text-white">{cuenta}</span> : null, 1.3)}
        {tab('hist', 'Historial')}
      </div>

      {vista === 'enviar' && puedeEnviar && <Enviar aviso={aviso} />}
      {vista === 'pend' && <PorConfirmar aviso={aviso} />}
      {vista === 'hist' && <HistorialEnvios />}

      {msg && <div className="fixed inset-x-4 bottom-[176px] z-40 mx-auto max-w-[420px] rounded-2xl bg-ink px-4 py-3 text-center text-[13px] font-extrabold text-white lg:bottom-24">{msg}</div>}
    </div>
  )
}
