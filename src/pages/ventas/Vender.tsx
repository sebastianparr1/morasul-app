import { useMemo, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthContext'
import { useSabores } from '../../lib/datos'
import { claveNombre, useDeudasPendientes } from '../../lib/deudas'
import { useStockMap, usePrecios, usePanel } from '../../lib/datos'
import { encolar, reintentar, useCola, type ItemVenta, type ItemCorreccion, type LineaVenta } from '../../lib/cola'
import { money, uuid } from '../../lib/formato'
import type { Sede } from '../../lib/permisos'
import { useEnLinea } from '../../lib/useEnLinea'
import Glifo from '../../components/Glifo'
import { Hoja } from '../../components/Hoja'
import PagoSelector, { PAGO_INICIAL, pagosDe, textoPago, type Pago } from '../../components/PagoSelector'
import { VistaDescuento, VistaExcepcion } from '../../components/AjustesPrecio'
import { descuentoEnPesos, puedeAjustar, type DescuentoElegido, type ExcepcionElegida } from '../../lib/ajustes'

interface Linea { qty: number }

export default function Vender({ sede, aviso }: { sede: Sede; aviso: (t: string) => void }) {
  const { perfil } = useAuth()
  const enLinea = useEnLinea()
  const { sabores } = useSabores()
  const { mapa: stock } = useStockMap()
  const precios = usePrecios(sede)
  const panel = usePanel()
  const cola = useCola()
  const deudasPend = useDeudasPendientes()

  const [carro, setCarro] = useState<Record<string, Linea>>({})
  const [cobrando, setCobrando] = useState(false)
  const [pago, setPago] = useState<Pago>(PAGO_INICIAL)
  const [hecho, setHecho] = useState<string | null>(null) // id del item de la cola recién guardado
  const [reemplaza, setReemplaza] = useState<string | null>(null) // venta que la próxima confirmación corrige
  const [motivo, setMotivo] = useState('')
  const [guardando, setGuardando] = useState(false)
  const bloqueo = useRef(false) // evita dos ventas por un doble toque antes de que se repinte
  // Descuento y excepción de precio: solo admin y Producción en Principal (el servidor lo vuelve a validar)
  const [descuento, setDescuento] = useState<DescuentoElegido | null>(null)
  const [excep, setExcep] = useState<Record<string, ExcepcionElegida>>({})
  const [vista, setVista] = useState<'cobrar' | 'descuento' | 'excepcion'>('cobrar')
  const puedeAjustarPrecio = puedeAjustar(perfil?.rol, sede)

  // Al corregir, lo de la venta original vuelve a estar disponible
  const deudores = (() => {
    const vistos = new Map<string, string>()
    for (const d of deudasPend.data ?? []) if (d.sede === sede && !vistos.has(claveNombre(d.nombre))) vistos.set(claveNombre(d.nombre), d.nombre.trim())
    for (const i of cola.items) if (i.tipo === 'venta' && i.fiado && i.sede === sede && !vistos.has(claveNombre(i.fiado))) vistos.set(claveNombre(i.fiado), i.fiado)
    return [...vistos.values()]
  })()
  const original = reemplaza ? cola.items.find((i): i is ItemVenta => i.id === reemplaza && i.tipo === 'venta') : undefined
  const disponible = (id: string) => (stock.get(`${id}|${sede}`) ?? 0) + (original?.lineas.find((l) => l.flavor_id === id)?.quantity ?? 0)
  const listaLinea = (id: string) => precios.precioDe(sabores.find((x) => x.id === id)!)
  const precioLinea = (id: string) => (puedeAjustarPrecio ? excep[id]?.precio : undefined) ?? listaLinea(id)

  const lineas = useMemo(() => sabores.filter((s) => carro[s.id]?.qty > 0), [sabores, carro])
  const cantidad = lineas.reduce((a, s) => a + carro[s.id].qty, 0)
  const subtotal = lineas.reduce((a, s) => a + carro[s.id].qty * precioLinea(s.id), 0)
  const descVal = puedeAjustarPrecio ? descuentoEnPesos(subtotal, descuento) : 0
  const total = subtotal - descVal // lo realmente cobrado: los pagos, el recaudo, el fiado y los informes usan este monto
  const nExcepciones = lineas.filter((s) => puedeAjustarPrecio && excep[s.id]).length
  const preciosListos = sabores.length > 0 && sabores.every((s) => Number.isFinite(precios.precioDe(s)))
  const hoyDeSede = sede === 'principal' ? panel.hoyP : panel.hoyG
  const itemHecho = cola.items.find((i): i is ItemVenta | ItemCorreccion => i.id === hecho && (i.tipo === 'venta' || i.tipo === 'correccion')) ?? null

  function sumar(id: string, d: number) {
    const q = (carro[id]?.qty ?? 0) + d
    if (d > 0) {
      if (disponible(id) <= 0) return aviso('Sin stock de este sabor')
      if (q > disponible(id)) return aviso(`Solo quedan ${disponible(id)} de este sabor`)
    }
    setCarro((c) => {
      const n = { ...c }
      if (q <= 0) delete n[id]
      else n[id] = { qty: q }
      return n
    })
  }

  function nueva() {
    setCarro({}); setPago(PAGO_INICIAL); setCobrando(false); setHecho(null); setReemplaza(null); setMotivo('')
    setDescuento(null); setExcep({}); setVista('cobrar')
  }

  const esFiado = pago.metodo === 'fiado' && !reemplaza
  const origenFiado = !!original?.fiado
  // Un 100 % de descuento o un precio de $0 deja la venta en $0 (cortesía): se permite, menos en fiado, que necesita una deuda
  const puedeConfirmar = cantidad > 0 && total >= 0 && Number.isFinite(total) && !guardando && (!reemplaza || motivo.trim() !== '') && (!esFiado || (pago.deudor.trim() !== '' && total > 0))

  async function confirmar() {
    if (!puedeConfirmar || !perfil || bloqueo.current) return
    bloqueo.current = true
    setGuardando(true)
    const lns: LineaVenta[] = lineas.map((s) => {
      const e = puedeAjustarPrecio ? excep[s.id] : undefined
      return { flavor_id: s.id, label: s.label, quantity: carro[s.id].qty, unit_price: precioLinea(s.id), lista: listaLinea(s.id), ...(e ? { excepcion: e.motivo } : {}) }
    })
    // Al corregir: si ya tenía descuento y ahora no, se quita; si tiene, se manda (el servidor lo conserva si es el mismo)
    const ajustes = descVal > 0 && descuento
      ? { descuento: descVal, pct: descuento.tipo === 'pct' ? descuento.valor : null, motivo: descuento.motivo }
      : reemplaza && (original?.descuento ?? 0) > 0 ? { quitar: true as const } : undefined
    const base = { id: uuid(), creado: Date.now(), estado: 'por_enviar' as const, sede, lineas: lns, pagos: origenFiado || esFiado ? { efectivo: 0, nequi: 0, llave: 0 } : pagosDe(pago, total), total, subtotal, descuento: descVal, ...(ajustes ? { ajustes } : {}), usuarioId: perfil.userId, usuario: perfil.nombre }
    const item: ItemVenta | ItemCorreccion = reemplaza ? { ...base, tipo: 'correccion', ventaId: reemplaza, motivo: motivo.trim() } : { ...base, tipo: 'venta', ...(esFiado ? { fiado: pago.deudor.trim() } : {}) }
    await encolar(item)
    setHecho(item.id)
    setCobrando(false)
    setGuardando(false)
    bloqueo.current = false
  }

  return (
    <div>
      <div className="mt-3.5 flex items-center gap-2 rounded-[18px] bg-white px-3.5 py-2.5 text-[13px] font-bold text-ink2">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5B5280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14" /></svg>
        Las ventas se guardan en el celular y se envían solas cuando vuelva la señal.
      </div>

      <div className="mt-3 flex gap-2.5">
        <div className="flex-1 rounded-[20px] bg-lila px-3.5 py-3">
          <div className="text-[13px] font-bold text-[#3B3066]">{sede === 'gacha' ? 'Gacha' : 'Principal'} hoy</div>
          <div className="font-display text-2xl font-semibold">{hoyDeSede} {hoyDeSede === 1 ? 'helado' : 'helados'}</div>
        </div>
        <div className="flex-1 rounded-[20px] bg-white px-3.5 py-3">
          <div className="text-[13px] font-bold text-ink2">Precio</div>
          <div className="mt-0.5 text-[13px] font-extrabold">
            {preciosListos ? `Crema ${money(precios.base.crema)} · Agua ${money(precios.base.agua)}` : 'Cargando precios…'}
          </div>
        </div>
      </div>

      {reemplaza && (
        <div className="mt-3 rounded-[18px] bg-warn-bg px-3.5 py-3 text-[13px] font-extrabold text-warn">
          Estás corrigiendo la venta anterior. Al confirmar, la nueva reemplaza a esa y queda el motivo.
        </div>
      )}

      <div className="mt-5 flex items-baseline justify-between">
        <h2 className="m-0 font-display text-[21px] font-semibold">¿Qué sabor sale?</h2>
        <span className="text-[13px] font-bold text-ink2">Toca para sumar</span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {sabores.map((s) => {
          const q = carro[s.id]?.qty ?? 0
          const quedan = disponible(s.id)
          const agotado = quedan <= 0
          return (
            <div
              key={s.id} role="button" tabIndex={0} onClick={() => sumar(s.id, 1)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') sumar(s.id, 1) }}
              className={`relative box-border flex min-h-[128px] cursor-pointer flex-col justify-between overflow-hidden rounded-card px-3 pb-5 pt-3 ${agotado && q === 0 ? 'opacity-55' : ''}`}
              style={{ background: s.bg, border: `3px solid ${q > 0 ? s.dark : 'transparent'}` }}
            >
              <div className="flex items-start justify-between">
                <Glifo kind={s.kind} fruit={s.fruit} leaf={s.leaf} size={44} />
                <span className="rounded-full px-2.5 py-[3px] text-[13px] font-extrabold text-white" style={{ background: s.dark }}>{s.tipo}</span>
              </div>
              <div>
                <div className="mt-2 font-display text-[15px] font-semibold leading-[1.15]">{s.label}</div>
                <div className="mt-0.5 text-[13px] font-bold text-[#4B4272]">
                  {agotado ? 'Agotado' : `Quedan ${quedan}`} · {Number.isFinite(precios.precioDe(s)) ? money(precios.precioDe(s)) : '—'}
                </div>
              </div>
              {q > 0 && (
                <div className="absolute inset-x-0 bottom-0 flex h-[52px] items-center justify-between px-1.5 text-white" style={{ background: s.dark }}>
                  <button aria-label="Quitar uno" onClick={(e) => { e.stopPropagation(); sumar(s.id, -1) }} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.22]">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round"><path d="M6 12h12" /></svg>
                  </button>
                  <span className="font-display text-[22px] font-semibold">{q}</span>
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.22]">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round"><path d="M12 6v12M6 12h12" /></svg>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Barra de cobro: encima de la barra de navegación en móvil */}
      <div className="fixed inset-x-0 bottom-[84px] z-10 flex items-start gap-3 rounded-t-[28px] bg-white px-4 pb-3 pt-3 shadow-[0_-4px_20px_rgba(43,33,82,0.1)] lg:bottom-0 lg:left-[250px]">
        <div className="flex-1">
          <div className="text-[13px] font-bold text-ink2">{cantidad === 0 ? 'Sin helados' : `${cantidad} ${cantidad === 1 ? 'helado' : 'helados'}`}</div>
          <div className="font-display text-[28px] font-semibold leading-[1.1]">{money(total)}</div>
        </div>
        <button
          onClick={() => { if (cantidad > 0) setCobrando(true) }} disabled={cantidad === 0 || !preciosListos}
          className={`h-14 rounded-[20px] px-7 text-[17px] font-extrabold text-white ${cantidad > 0 && preciosListos ? 'bg-brand' : 'bg-[#B8B2D0]'}`}
        >Cobrar</button>
      </div>

      {cobrando && (
        <Hoja onClose={() => { setCobrando(false); setVista('cobrar') }}>
          {vista === 'descuento' ? (
            <VistaDescuento
              subtotal={subtotal} actual={descuento} onVolver={() => setVista('cobrar')}
              onAplicar={(d) => { setDescuento(d); setVista('cobrar') }} onQuitar={() => { setDescuento(null); setVista('cobrar') }}
            />
          ) : vista === 'excepcion' ? (
            <VistaExcepcion
              lineas={lineas.map((s) => ({ id: s.id, label: s.label, qty: carro[s.id].qty, lista: listaLinea(s.id), actual: excep[s.id] ?? null }))}
              onVolver={() => setVista('cobrar')}
              onAplicar={(id, e) => setExcep((x) => { const n = { ...x }; if (e) n[id] = e; else delete n[id]; return n })}
            />
          ) : (
            <>
              <div className="mt-3.5 flex items-center justify-between">
                <h2 className="m-0 font-display text-[22px] font-semibold">Cobrar</h2>
                <div className="font-display text-[26px] font-semibold text-brand">{money(total)}</div>
              </div>
              {descVal > 0 && <div className="text-right text-[13px] font-bold text-ink2">Antes {money(subtotal)} · descuento − {money(descVal)}</div>}
              <div className="mt-2 max-h-[150px] overflow-y-auto">
                {lineas.map((s) => {
                  const e = puedeAjustarPrecio ? excep[s.id] : undefined
                  return (
                    <div key={s.id} className="flex items-center justify-between gap-2 py-1.5 text-sm font-bold">
                      <span className="min-w-0 flex-1">{carro[s.id].qty} × {s.label}{e && <span className="ml-1.5 rounded-full bg-warn-bg px-2 py-0.5 text-[13px] font-extrabold text-warn">precio especial</span>}</span>
                      <span>{e && <span className="mr-1.5 font-bold text-ink2 line-through">{money(carro[s.id].qty * listaLinea(s.id))}</span>}{money(carro[s.id].qty * precioLinea(s.id))}</span>
                    </div>
                  )
                })}
              </div>
              {puedeAjustarPrecio && (
                <div className="mt-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button type="button" onClick={() => setVista('descuento')} className="min-h-[48px] rounded-[16px] border-2 border-brand bg-white px-2 text-[13px] font-extrabold leading-[1.2] text-brand">{descuento ? 'Cambiar descuento' : 'Aplicar descuento'}</button>
                    <button type="button" onClick={() => setVista('excepcion')} className="min-h-[48px] rounded-[16px] border-2 border-brand bg-white px-2 text-[13px] font-extrabold leading-[1.2] text-brand">{nExcepciones > 0 ? 'Cambiar precios especiales' : 'Hacer excepción de precio'}</button>
                  </div>
                  {descVal > 0 && descuento && <div className="mt-2 rounded-[12px] bg-warn-bg px-3 py-2 text-[13px] font-extrabold leading-[1.35] text-warn">Descuento − {money(descVal)}{descuento.tipo === 'pct' ? ` (${descuento.valor} %)` : ''} · {descuento.motivo}</div>}
                  {nExcepciones > 0 && <div className="mt-2 rounded-[12px] bg-warn-bg px-3 py-2 text-[13px] font-extrabold leading-[1.35] text-warn">{lineas.filter((s) => excep[s.id]).map((s) => `${s.label}: ${money(excep[s.id].precio)} (${excep[s.id].motivo})`).join(' · ')}</div>}
                </div>
              )}
              <div className="mt-3 text-[13px] font-extrabold text-ink2">¿Cómo pagó?</div>
              {total === 0 ? (
                <div className="mt-2 rounded-[14px] bg-[#FFF1A0] px-3 py-2.5 text-[13px] font-extrabold text-[#5C4300]">Esta venta queda en $0 (sin cobro). Se guarda con su motivo.</div>
              ) : origenFiado ? (
                <div className="mt-2 rounded-[14px] bg-[#FFF1A0] px-3 py-2.5 text-[13px] font-extrabold text-[#5C4300]">Venta fiada a {original?.fiado}: sigue sin pago hasta que marquen "Ya pagó" en Deudas.</div>
              ) : (
                <div className="mt-2"><PagoSelector total={total} valor={pago} onChange={setPago} permitirFiado={!reemplaza} deudores={deudores} /></div>
              )}
              {reemplaza && (
                <>
                  <div className="mt-3 text-[13px] font-extrabold text-ink2">¿Por qué la corriges? (obligatorio)</div>
                  <input
                    value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: marqué Nequi y fue efectivo"
                    className="mt-1.5 box-border h-12 w-full rounded-[14px] border-2 border-lila px-3 text-[15px] font-bold outline-none"
                  />
                </>
              )}
              <div className="mt-4 flex gap-2.5">
                <button onClick={() => setCobrando(false)} className="h-14 flex-1 rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Volver</button>
                <button onClick={confirmar} disabled={!puedeConfirmar} className={`h-14 flex-[2] rounded-[20px] text-[17px] font-extrabold text-white ${puedeConfirmar ? 'bg-brand' : 'bg-[#B8B2D0]'}`}>
                  {reemplaza ? 'Guardar corrección' : esFiado ? 'Anotar fiado' : 'Confirmar venta'}
                </button>
              </div>
            </>
          )}
        </Hoja>
      )}

      {itemHecho && (
        <Hoja onClose={nueva}>
          <div className="px-0 pb-1 pt-4 text-center">
            <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
            </div>
            <h2 className="mb-0 mt-3.5 font-display text-2xl font-semibold">{itemHecho.tipo === 'correccion' ? '¡Corrección guardada!' : itemHecho.tipo === 'venta' && itemHecho.fiado ? '¡Fiado anotado!' : '¡Venta guardada!'}</h2>
            <div className="mt-1.5 text-sm font-bold text-ink2">
              {itemHecho.lineas.reduce((a, l) => a + l.quantity, 0)} helados · {money(itemHecho.total)} · {itemHecho.tipo === 'venta' && itemHecho.fiado ? `Fiado a ${itemHecho.fiado} (sin pagar)` : textoPago(itemHecho.pagos)}
              {(itemHecho.descuento ?? 0) > 0 && <div className="mt-1 text-[13px] font-bold text-warn">Con descuento de {money(itemHecho.descuento ?? 0)} (antes {money(itemHecho.subtotal ?? itemHecho.total)})</div>}
            </div>
            <EstadoEnvio estado={itemHecho.estado} error={itemHecho.error} enLinea={enLinea} onReintentar={() => reintentar(itemHecho.id)} />
            <button onClick={nueva} className="mt-5 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Nueva venta</button>
            {itemHecho.tipo === 'venta' && (
              <>
                <button
                  onClick={() => { setReemplaza(itemHecho.id); setHecho(null); setMotivo('') }}
                  className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand"
                >Corregir esta venta</button>
                <div className="mt-2 text-[13px] font-bold text-ink2">Si te equivocaste, vuelves a la canasta y la venta nueva reemplaza a esta.</div>
              </>
            )}
          </div>
        </Hoja>
      )}
    </div>
  )
}

export function EstadoEnvio({ estado, error, enLinea, onReintentar }: { estado: string; error?: string; enLinea: boolean; onReintentar: () => void }) {
  if (estado === 'enviada') return <div className="mt-3 inline-flex rounded-full bg-ok-bg px-3 py-1.5 text-[13px] font-extrabold text-[#2F5A12]">Enviada</div>
  if (estado === 'error') {
    return (
      <div className="mt-3">
        <div className="inline-flex rounded-full bg-err-bg px-3 py-1.5 text-[13px] font-extrabold text-err-dark">No se pudo enviar</div>
        {error && <div className="mt-1.5 text-[13px] font-bold text-err-dark">{error}</div>}
        <button onClick={onReintentar} className="ml-2 h-11 rounded-full bg-brand px-4 text-[13px] font-extrabold text-white">Reintentar</button>
      </div>
    )
  }
  return (
    <div className="mt-3 inline-flex rounded-full bg-warn-bg px-3 py-1.5 text-[13px] font-extrabold text-warn">
      {enLinea ? 'Enviando…' : 'Se enviará cuando haya señal'}
    </div>
  )
}
