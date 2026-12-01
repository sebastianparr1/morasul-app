import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { usePedidos } from '../lib/envios'
import Estado from '../components/Estado'
import Campana from '../components/Campana'
import Hacer from './pedidos/Hacer'
import Despachar from './pedidos/Despachar'
import HistorialPedidos from './pedidos/HistorialPedidos'

type Vista = 'hacer' | 'desp' | 'hist'

/** Gacha pide, Principal despacha. Piden: Venta y admin. Despachan: Producción y admin (docs/01, matriz de Roles). */
export default function Pedidos() {
  const { perfil } = useAuth()
  const rol = perfil!.rol
  const puedePedir = rol === 'admin' || rol === 'seller'
  const puedeDespachar = rol === 'admin' || rol === 'production'
  const [params] = useSearchParams()
  const ver = params.get('ver') // la alerta del Panel llega con ?ver=despachar
  const [vista, setVista] = useState<Vista>(ver === 'despachar' && puedeDespachar ? 'desp' : ver === 'historial' ? 'hist' : puedePedir ? 'hacer' : 'desp')
  const pedidos = usePedidos()
  const porDespachar = (pedidos.data ?? []).filter((p) => p.estado === 'pedido').length

  const tab = (v: Vista, txt: string, flex = 1) => (
    <button onClick={() => setVista(v)} style={{ flex }} className={`h-11 rounded-2xl text-sm font-extrabold ${vista === v ? 'bg-brand text-white' : 'bg-transparent text-brand'}`}>{txt}</button>
  )

  return (
    <div>
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-ink2">Gacha pide, Principal despacha</div>
          <h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">{puedeDespachar ? 'Pedidos' : 'Pedir helados'}</h1>
        </div>
        {puedeDespachar && porDespachar > 0 ? <div className="rounded-full bg-[#E0452B] px-3 py-1.5 text-[13px] font-extrabold text-white">{porDespachar} por despachar</div> : <Estado />}
        <Campana />
      </div>

      <div className="mt-3.5 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">
        {puedePedir && tab('hacer', 'Hacer pedido')}
        {puedeDespachar && tab('desp', 'Por despachar', 1.2)}
        {tab('hist', 'Historial')}
      </div>

      {vista === 'hacer' && puedePedir && <Hacer irADespachar={puedeDespachar ? () => setVista('desp') : () => setVista('hist')} />}
      {vista === 'desp' && puedeDespachar && <Despachar />}
      {vista === 'hist' && <HistorialPedidos />}
    </div>
  )
}
