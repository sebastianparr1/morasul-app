import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useLotes } from '../lib/lotes'
import Estado from '../components/Estado'
import Campana from '../components/Campana'
import Registrar from './produccion/Registrar'
import Lotes from './produccion/Lotes'

export default function Produccion() {
  const { perfil } = useAuth()
  const [params] = useSearchParams()
  // La alerta de lotes por vencer abre directo "Lotes > Por vencer"
  const porVencer = params.get('ver') === 'vencen'
  const [vista, setVista] = useState<'registrar' | 'lotes'>(porVencer ? 'lotes' : 'registrar')
  const lotes = useLotes()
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
          <div className="text-[13px] font-bold text-ink2">{vista === 'registrar' ? `Hola, ${perfil!.nombre}` : 'Lotes de producción'}</div>
          <h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Producción</h1>
        </div>
        {vista === 'lotes' && lotes.data ? <div className="rounded-full bg-white px-3.5 py-2 text-[13px] font-extrabold">{lotes.data.length} lotes</div> : <Estado />}
        <Campana />
      </div>

      <div className="mt-3.5 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">{tab('registrar', 'Registrar')}{tab('lotes', 'Lotes')}</div>

      {vista === 'registrar' ? <Registrar verLotes={() => setVista('lotes')} /> : <Lotes inicial={porVencer ? 'prox' : 'todos'} aviso={aviso} />}

      {msg && <div className="fixed inset-x-4 bottom-[104px] z-40 mx-auto max-w-[420px] rounded-2xl bg-ink px-4 py-3 text-center text-[13px] font-extrabold text-white">{msg}</div>}
    </div>
  )
}
