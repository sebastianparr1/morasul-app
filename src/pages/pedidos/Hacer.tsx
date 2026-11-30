import { useState } from 'react'
import { useAuth } from '../../auth/AuthContext'
import { useConfig, useSabores, useStockMap } from '../../lib/datos'
import { encolar, reintentar, useCola, type ItemPedido } from '../../lib/cola'
import { uuid } from '../../lib/formato'
import { useEnLinea } from '../../lib/useEnLinea'
import Glifo from '../../components/Glifo'
import { Hoja } from '../../components/Hoja'
import { EstadoEnvio } from '../ventas/Vender'

/** Gacha pide a Principal. Se guarda en el celular con UUID y se envía sola (funciona sin señal). */
export default function Hacer({ irADespachar }: { irADespachar?: () => void }) {
  const { perfil } = useAuth()
  const { sabores } = useSabores()
  const { mapa: stock, enCamino } = useStockMap()
  const { umbralBajo } = useConfig()
  const { items } = useCola()
  const enLinea = useEnLinea()
  const [q, setQ] = useState<Record<string, number>>({})
  const [hecho, setHecho] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const total = Object.values(q).reduce((a, n) => a + n, 0)
  const set = (id: string, n: number) => setQ((c) => { const x = { ...c }; if (n <= 0) delete x[id]; else x[id] = n; return x })
  const itemHecho = items.find((i): i is ItemPedido => i.id === hecho && i.tipo === 'pedido') ?? null

  async function enviar() {
    if (total === 0 || guardando || !perfil) return
    setGuardando(true)
    const id = uuid()
    await encolar({
      tipo: 'pedido', id, creado: Date.now(), estado: 'por_enviar', usuarioId: perfil.userId, usuario: perfil.nombre,
      lineas: sabores.filter((s) => (q[s.id] ?? 0) > 0).map((s) => ({ flavor_id: s.id, label: s.label, cantidad: q[s.id] })),
    })
    setQ({}); setHecho(id); setGuardando(false)
  }

  return (
    <div className="pb-[110px]">
      <div className="mt-3.5 rounded-[18px] bg-brand-soft px-3.5 py-3 text-sm font-bold leading-[1.4] text-[#3A2D70]">
        Pide solo lo que necesitas. Al enviar, a Principal le llega una alerta para preparar tu pedido.
      </div>
      <div className="mt-3 rounded-card bg-white px-3.5 py-1">
        {sabores.map((s) => {
          const n = q[s.id] ?? 0
          const enGacha = stock.get(`${s.id}|gacha`) ?? 0
          return (
            <div key={s.id} className="flex items-center gap-2.5 border-t border-line py-2.5 first:border-t-0">
              <div className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl" style={{ background: s.bg }}>
                <Glifo kind={s.kind} fruit={s.fruit} leaf={s.leaf} size={34} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-extrabold leading-[1.15]">{s.label}</div>
                <div className="text-[13px] font-bold" style={{ color: enGacha <= umbralBajo ? '#B23A1E' : '#5B5280' }}>En Gacha: {enGacha}{(enCamino.get(s.id) ?? 0) > 0 ? ` · en camino ${enCamino.get(s.id)}` : ''}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button aria-label="Quitar" onClick={() => set(s.id, n - 1)} className={`h-11 w-11 rounded-[14px] text-2xl font-extrabold text-brand ${n ? 'bg-brand-soft' : 'bg-[#F1EFF8]'}`}>−</button>
                <div className="min-w-[30px] text-center font-display text-[22px] font-semibold">{n}</div>
                <button aria-label="Agregar" onClick={() => set(s.id, n + 1)} className="h-11 w-11 rounded-[14px] bg-brand text-2xl font-extrabold text-white">+</button>
              </div>
            </div>
          )
        })}
      </div>

      <div className="fixed inset-x-0 bottom-[84px] z-10 rounded-t-[28px] bg-white px-4 pb-3 pt-3.5 shadow-[0_-4px_20px_rgba(43,33,82,0.1)] lg:bottom-0 lg:left-[250px]">
        <button onClick={enviar} disabled={total === 0 || guardando} className={`h-[60px] w-full rounded-[20px] text-[17px] font-extrabold text-white ${total > 0 ? 'bg-brand' : 'bg-[#B8B2D0]'}`}>
          {total > 0 ? `Enviar pedido (${total} helados)` : 'Elige cuántos necesitas'}
        </button>
      </div>

      {itemHecho && (
        <Hoja onClose={() => setHecho(null)}>
          <div className="pt-4 text-center">
            <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
            </div>
            <h2 className="mb-0 mt-3.5 font-display text-2xl font-semibold">{itemHecho.estado === 'enviada' ? '¡Pedido enviado!' : '¡Pedido guardado!'}</h2>
            <div className="mt-1.5 text-[15px] font-bold text-ink2">
              {itemHecho.lineas.reduce((a, l) => a + l.cantidad, 0)} helados pedidos a Principal.{itemHecho.estado === 'enviada' ? ' Ya les llegó la alerta.' : ''}
            </div>
            <EstadoEnvio estado={itemHecho.estado} error={itemHecho.error} enLinea={enLinea} onReintentar={() => reintentar(itemHecho.id)} />
            <button onClick={() => { setHecho(null); irADespachar?.() }} className="mt-5 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Listo</button>
          </div>
        </Hoja>
      )}
    </div>
  )
}
