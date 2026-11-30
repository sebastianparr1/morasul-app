import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSabores, useStockMap } from '../../lib/datos'
import { uuid } from '../../lib/formato'
import { useEnLinea } from '../../lib/useEnLinea'
import Glifo from '../../components/Glifo'
import { Hoja } from '../../components/Hoja'

/** Crear un envío Principal → Gacha. Necesita señal (el servidor revisa el stock y numera). */
export default function Enviar({ aviso }: { aviso: (t: string) => void }) {
  const { sabores } = useSabores()
  const { mapa: stock } = useStockMap()
  const enLinea = useEnLinea()
  const qc = useQueryClient()
  const [carro, setCarro] = useState<Record<string, number>>({})
  const [revisando, setRevisando] = useState(false)
  const [hecho, setHecho] = useState<number | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Mismo UUID mientras el contenido del envío no cambie: si el envío se repite no se crea otro.
  const intento = useRef<{ clave: string; id: string } | null>(null)
  const bloqueo = useRef(false)

  const hay = (id: string) => Math.max(0, stock.get(`${id}|principal`) ?? 0)
  const elegidos = sabores.filter((s) => (carro[s.id] ?? 0) > 0)
  const total = elegidos.reduce((a, s) => a + carro[s.id], 0)

  function mover(id: string, label: string, d: number) {
    const q = (carro[id] ?? 0) + d
    if (d > 0) {
      if (hay(id) === 0) return aviso(`${label} está agotado en Principal`)
      if (q > hay(id)) return aviso(`Solo hay ${hay(id)} de ${label}`)
    }
    setCarro((c) => { const n = { ...c }; if (q <= 0) delete n[id]; else n[id] = q; return n })
  }

  async function confirmar() {
    if (total === 0 || !enLinea || bloqueo.current) return
    bloqueo.current = true
    setGuardando(true); setError(null)
    const items = elegidos.map((s) => ({ flavor_id: s.id, quantity: carro[s.id] }))
    const clave = JSON.stringify(items)
    if (intento.current?.clave !== clave) intento.current = { clave, id: uuid() }
    try {
      const { error: e } = await supabase.rpc('crear_envio', { p_client_id: intento.current.id, p_items: items })
      if (e) { setError(/fetch|network|Load failed/i.test(e.message) ? 'No hubo conexión. No se creó el envío; intenta de nuevo.' : e.message); return }
      intento.current = null
      setHecho(total); setCarro({}); setRevisando(false)
      await Promise.all(['envios-pendientes', 'stock', 'pedidos'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    } catch {
      setError('No hubo conexión. No se creó el envío; intenta de nuevo.')
    } finally {
      bloqueo.current = false
      setGuardando(false)
    }
  }

  return (
    <div className="pb-[110px]">
      <div className="mt-3.5 rounded-[20px] bg-lila px-3.5 py-3 text-[13px] font-extrabold text-[#3B3066]">Elige cuántos de cada sabor mandas. Gacha los cuenta cuando los confirme.</div>
      {!enLinea && <div className="mt-3 rounded-[18px] bg-warn-bg px-3.5 py-3 text-[13px] font-extrabold text-warn">Sin conexión. Crear un envío necesita señal, para revisar el stock de Principal.</div>}

      <div className="mt-3.5 rounded-card bg-white px-3.5 py-1">
        {sabores.map((s) => {
          const n = carro[s.id] ?? 0
          const agotado = hay(s.id) === 0
          return (
            <div key={s.id} className="flex items-center gap-2.5 border-t border-line py-2.5 first:border-t-0" style={{ opacity: agotado ? 0.5 : 1 }}>
              <div className="flex h-11 w-11 flex-none items-center justify-center rounded-[14px]" style={{ background: s.bg }}>
                <Glifo kind={s.kind} fruit={s.fruit} leaf={s.leaf} size={30} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-extrabold leading-[1.15]">{s.label}</div>
                <div className="text-[13px] font-bold" style={{ color: agotado ? '#A13B00' : '#5B5280' }}>{agotado ? 'Agotado en Principal' : `Hay ${hay(s.id)} en Principal`}</div>
              </div>
              <div className="flex items-center gap-2">
                <button aria-label="Quitar uno" onClick={() => mover(s.id, s.label, -1)} className="h-11 w-11 rounded-full bg-brand-soft text-xl font-extrabold text-brand">−</button>
                <span className="min-w-[26px] text-center font-display text-xl font-semibold">{n}</span>
                <button aria-label="Sumar uno" onClick={() => mover(s.id, s.label, 1)} className={`h-11 w-11 rounded-full text-xl font-extrabold text-white ${agotado ? 'bg-[#B8B2D0]' : 'bg-brand'}`}>+</button>
              </div>
            </div>
          )
        })}
      </div>

      <div className="fixed inset-x-0 bottom-[84px] z-10 rounded-t-[28px] bg-white px-4 pb-3 pt-3.5 shadow-[0_-4px_20px_rgba(43,33,82,0.1)] lg:bottom-0 lg:left-[250px]">
        <button onClick={() => { setError(null); setRevisando(true) }} disabled={total === 0 || !enLinea} className={`h-[60px] w-full rounded-[20px] text-[17px] font-extrabold text-white ${total > 0 && enLinea ? 'bg-brand' : 'bg-[#B8B2D0]'}`}>
          {total > 0 ? `Enviar ${total} ${total === 1 ? 'helado' : 'helados'} a Gacha` : 'Elige qué mandas'}
        </button>
      </div>

      {revisando && (
        <Hoja onClose={() => setRevisando(false)}>
          <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">Revisa el envío a Gacha</h2>
          <div className="mt-2 max-h-[300px] overflow-y-auto">
            {elegidos.map((s) => (
              <div key={s.id} className="flex justify-between border-t border-line py-2 text-sm font-bold"><span>{s.label}</span><span>{carro[s.id]}</span></div>
            ))}
          </div>
          <div className="flex justify-between border-t-2 border-ink pt-3 text-[15px] font-extrabold"><span>Total</span><span>{total} helados</span></div>
          <div className="mt-1.5 text-[13px] font-bold text-ink2">Se restan del stock de Principal y quedan por confirmar en Gacha.</div>
          {error && <div className="mt-3 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold text-err-dark">{error}</div>}
          <div className="mt-4 flex gap-2.5">
            <button onClick={() => setRevisando(false)} className="h-14 flex-1 rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Volver</button>
            <button onClick={confirmar} disabled={guardando || !enLinea} className={`h-14 flex-[2] rounded-[20px] text-[17px] font-extrabold text-white ${guardando || !enLinea ? 'bg-[#B8B2D0]' : 'bg-brand'}`}>{guardando ? 'Enviando…' : 'Confirmar envío'}</button>
          </div>
        </Hoja>
      )}

      {hecho !== null && (
        <Hoja onClose={() => setHecho(null)}>
          <div className="pt-4 text-center">
            <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
            </div>
            <h2 className="mb-0 mt-3.5 font-display text-2xl font-semibold">Envío creado</h2>
            <div className="mt-1.5 text-sm font-bold text-ink2">{hecho} helados salieron de Principal y quedan por confirmar en Gacha.</div>
            <button onClick={() => setHecho(null)} className="mt-5 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Listo</button>
          </div>
        </Hoja>
      )}
    </div>
  )
}
