import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSabores, useStockMap } from '../../lib/datos'
import { usePedidos, usePerfiles, type PedidoFila } from '../../lib/envios'
import { fechaBogota, fechaCorta, hace, horaBogota } from '../../lib/fechas'
import { uuid } from '../../lib/formato'
import { useEnLinea } from '../../lib/useEnLinea'
import Glifo from '../../components/Glifo'
import ErrorConsulta from '../../components/ErrorConsulta'
import { Hoja } from '../../components/Hoja'

/** Principal (y admin) despacha: crea el envío normal que Gacha confirma y deja el pedido enlazado con reception_id. Necesita señal. */
export default function Despachar() {
  const { todos } = useSabores()
  const { mapa: stock } = useStockMap()
  const pedidos = usePedidos()
  const perfiles = usePerfiles()
  const enLinea = useEnLinea()
  const qc = useQueryClient()
  const [abierto, setAbierto] = useState<string | null>(null)
  const [cant, setCant] = useState<Record<string, number>>({})
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listo, setListo] = useState(false)
  const intento = useRef<{ clave: string; id: string } | null>(null)
  const bloqueo = useRef(false)

  const sabor = (id: string) => todos.find((s) => s.id === id)
  const hay = (id: string) => Math.max(0, stock.get(`${id}|principal`) ?? 0)
  const pendientes = (pedidos.data ?? []).filter((p) => p.estado === 'pedido').map((p) => ({ ...p, pedido_items: p.pedido_items ?? [] })).reverse()
  const pedido = pendientes.find((p) => p.id === abierto) ?? null

  function abrir(p: PedidoFila) {
    // Por defecto sale lo que se pidió, o lo que alcance en Principal
    setCant(Object.fromEntries(p.pedido_items.map((i) => [i.flavor_id, Math.min(i.cantidad, hay(i.flavor_id))])))
    setError(null); setListo(false); setAbierto(p.id)
  }

  const sale = (id: string) => cant[id] ?? 0
  const total = pedido ? pedido.pedido_items.reduce((a, i) => a + sale(i.flavor_id), 0) : 0
  const incompleto = pedido ? pedido.pedido_items.some((i) => sale(i.flavor_id) < i.cantidad) : false

  async function despachar() {
    if (!pedido || total === 0 || !enLinea || bloqueo.current) return
    bloqueo.current = true
    setGuardando(true); setError(null)
    const items = pedido.pedido_items.filter((i) => sale(i.flavor_id) > 0).map((i) => ({ flavor_id: i.flavor_id, quantity: sale(i.flavor_id) }))
    const clave = pedido.id + JSON.stringify(items)
    if (intento.current?.clave !== clave) intento.current = { clave, id: uuid() }
    const falta = pedido.pedido_items.filter((i) => sale(i.flavor_id) < i.cantidad)
      .map((i) => `${sabor(i.flavor_id)?.label ?? 'Sabor'}: pediste ${i.cantidad}, salen ${sale(i.flavor_id)}`).join(' · ')
    try {
      const { error: e } = await supabase.rpc('despachar_pedido', { p_client_id: intento.current.id, p_pedido_id: pedido.id, p_items: items, p_detalle: falta || null })
      if (e) { setError(/fetch|network|Load failed/i.test(e.message) ? 'No hubo conexión. No se creó el envío; intenta de nuevo.' : e.message); return }
      intento.current = null
      setListo(true)
      await Promise.all(['pedidos', 'pedidos-pendientes', 'envios-pendientes', 'stock', 'alertas-db'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    } catch {
      setError('No hubo conexión. No se creó el envío; intenta de nuevo.')
    } finally {
      bloqueo.current = false
      setGuardando(false)
    }
  }

  return (
    <div>
      {pedidos.isPending && !pedidos.data && <div className="mt-3.5 h-40 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {pedidos.isError && !pedidos.data && <ErrorConsulta error={pedidos.error} que="los pedidos por despachar" onReintentar={() => void pedidos.refetch()} />}
      {pedidos.data && pendientes.length === 0 && (
        <div className="mt-3.5 rounded-card bg-ok-bg px-4 py-6 text-center text-[15px] font-extrabold text-[#2F5A12]">No hay pedidos por despachar.</div>
      )}

      {pendientes.map((p) => {
        const corto = p.pedido_items.some((i) => hay(i.flavor_id) < i.cantidad)
        return (
          <div key={p.id} className="mt-3.5 rounded-card bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-display text-[19px] font-semibold">Pedido de Gacha <span className="ml-1 rounded-full bg-[#D6F0E8] px-2.5 py-0.5 align-middle text-[13px] font-extrabold text-[#1F6B55]">Sede Gacha</span></div>
                <div className="text-[13px] font-bold text-ink2">Pidió {(p.pedido_por && perfiles.data?.[p.pedido_por]) || 'alguien de Gacha'} · {fechaCorta(fechaBogota(new Date(p.creado_en).getTime()))}, {horaBogota(new Date(p.creado_en).getTime())} · {hace(p.creado_en).toLowerCase()}</div>
              </div>
              <span className="rounded-full bg-err-bg px-3 py-[5px] text-[13px] font-extrabold text-err-dark">Pendiente</span>
            </div>
            {p.nota && <div className="mt-2 rounded-[14px] bg-err-bg px-3 py-2 text-[13px] font-extrabold text-err-dark">{p.nota}</div>}
            <div className="mt-2">
              {p.pedido_items.map((i) => {
                const s = sabor(i.flavor_id)
                const poco = hay(i.flavor_id) < i.cantidad
                return (
                  <div key={i.flavor_id} className="flex items-center gap-2.5 border-t border-line py-2">
                    <div className="flex h-10 w-10 items-center justify-center rounded-[14px]" style={{ background: s?.bg }}>{s && <Glifo kind={s.kind} fruit={s.fruit} leaf={s.leaf} size={28} />}</div>
                    <div className="flex-1">
                      <div className="text-[15px] font-extrabold leading-[1.15]">{s?.label ?? 'Sabor'}{s && !s.activo && <span className="ml-1.5 rounded-full bg-[#ECE9F5] px-2 py-0.5 align-middle text-[13px] font-extrabold text-ink2">Inactivo</span>}</div>
                      <div className="text-[13px] font-bold" style={{ color: poco ? '#B23A1E' : '#2F5A12' }}>Principal tiene {hay(i.flavor_id)}{poco ? '' : ' · alcanza'}{s && !s.activo ? ' · ya no se produce' : ''}</div>
                    </div>
                    <div className="font-display text-[22px] font-semibold">{i.cantidad}</div>
                  </div>
                )
              })}
            </div>
            {corto && <div className="mt-1.5 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">Hay sabores con menos stock del pedido. Puedes enviar menos y se le avisa a Gacha.</div>}
            <button onClick={() => abrir(p)} className="mt-3 h-14 w-full rounded-[18px] bg-brand text-base font-extrabold text-white">Preparar envío con este pedido</button>
          </div>
        )
      })}

      {pedido && (
        <Hoja onClose={() => setAbierto(null)}>
          {!listo ? (
            <>
              <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">Preparar el envío</h2>
              <div className="mt-1 text-[13px] font-bold text-ink2">Sale lo que alcance en Principal. Puedes bajar las cantidades.</div>
              <div className="mt-2 max-h-[300px] overflow-y-auto">
                {pedido.pedido_items.map((i) => {
                  const s = sabor(i.flavor_id)
                  const tope = Math.min(i.cantidad, hay(i.flavor_id))
                  const n = sale(i.flavor_id)
                  const menos = n < i.cantidad
                  const cambiar = (d: number) => setCant((c) => ({ ...c, [i.flavor_id]: Math.max(0, Math.min(tope, (c[i.flavor_id] ?? 0) + d)) }))
                  return (
                    <div key={i.flavor_id} className="flex items-center gap-2.5 border-t border-line py-2">
                      <div className="flex-1">
                        <div className="text-sm font-extrabold">{s?.label ?? 'Sabor'}{s && !s.activo && <span className="ml-1.5 rounded-full bg-[#ECE9F5] px-2 py-0.5 text-[13px] font-extrabold text-ink2">Inactivo</span>}</div>
                        <div className="text-[13px] font-bold" style={{ color: menos ? '#7A4A00' : '#5B5280' }}>
                          Pidieron {i.cantidad}{menos ? ` · salen ${n}` : ''}{hay(i.flavor_id) < i.cantidad ? ` · en Principal hay ${hay(i.flavor_id)}` : ''}
                        </div>
                      </div>
                      <button aria-label="Menos" onClick={() => cambiar(-1)} className="h-11 w-11 rounded-full bg-brand-soft text-xl font-extrabold text-brand">−</button>
                      <span className="min-w-[30px] text-center font-display text-[22px] font-semibold">{n}</span>
                      <button aria-label="Más" onClick={() => cambiar(1)} className="h-11 w-11 rounded-full bg-brand text-xl font-extrabold text-white">+</button>
                    </div>
                  )
                })}
              </div>
              <div className="flex justify-between border-t-2 border-ink pt-3 text-[15px] font-extrabold"><span>Total</span><span>{total} helados</span></div>
              {incompleto && total > 0 && <div className="mt-2 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">El pedido sale incompleto. Se le avisa a Gacha.</div>}
              {total === 0 && <div className="mt-2 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold text-err-dark">No hay stock en Principal para este pedido. Produce primero.</div>}
              {!enLinea && <div className="mt-2 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">Sin conexión. Despachar necesita señal.</div>}
              {error && <div className="mt-2 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold text-err-dark">{error}</div>}
              <div className="mt-4 flex gap-2.5">
                <button onClick={() => setAbierto(null)} className="h-14 flex-1 rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Volver</button>
                <button onClick={despachar} disabled={total === 0 || !enLinea || guardando} className={`h-14 flex-[2] rounded-[20px] text-[17px] font-extrabold text-white ${total > 0 && enLinea && !guardando ? 'bg-brand' : 'bg-[#B8B2D0]'}`}>{guardando ? 'Enviando…' : 'Confirmar envío'}</button>
              </div>
            </>
          ) : (
            <div className="pt-4 text-center">
              <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
                <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
              </div>
              <h2 className="mb-0 mt-3.5 font-display text-2xl font-semibold">Se creó el envío</h2>
              <div className="mt-1.5 text-sm font-bold text-ink2">Gacha lo confirma cuando llegue.</div>
              <button onClick={() => setAbierto(null)} className="mt-5 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Listo</button>
            </div>
          )}
        </Hoja>
      )}
    </div>
  )
}
