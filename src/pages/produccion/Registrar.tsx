import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useSabores } from '../../lib/datos'
import { fechaLote, lotesParaSumar, sumarMeses, textoLote, useAportes, useLotes, useProximoNumero, type Lote } from '../../lib/lotes'
import { hoyBogota } from '../../lib/fechas'
import { uuid } from '../../lib/formato'
import { useEnLinea } from '../../lib/useEnLinea'
import Glifo from '../../components/Glifo'
import { Hoja } from '../../components/Hoja'

export default function Registrar({ verLotes }: { verLotes: () => void }) {
  const { sabores, todos } = useSabores()
  const lotes = useLotes()
  const aportes = useAportes()
  const proximo = useProximoNumero()
  const enLinea = useEnLinea()
  const qc = useQueryClient()
  const hoy = hoyBogota()

  const [sel, setSel] = useState<string | null>(null)
  const [qty, setQty] = useState(1) // como en Ventas: empieza en 1 y cada toque suma 1
  const [confirmando, setConfirmando] = useState(false)
  const [hecho, setHecho] = useState<Lote | null>(null)
  /** null = mezcla nueva (lote nuevo, como siempre). Si no, id del lote al que se suma. Siempre arranca en "nueva" para no mezclar por error. */
  const [destino, setDestino] = useState<string | null>(null)
  const [sumado, setSumado] = useState<number | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)
  // Mismo UUID mientras sabor y cantidad no cambien: si el envío se repite (toque doble, corte de señal) no se crea otro lote.
  const intento = useRef<{ clave: string; id: string } | null>(null)
  const bloqueo = useRef(false)

  const sabor = sabores.find((s) => s.id === sel) ?? null
  const vence = sabor?.vidaMeses ? sumarMeses(hoy, sabor.vidaMeses) : null
  const codigo = vence && proximo.data ? textoLote(proximo.data, vence) : null

  // Lo producido hoy sale de los aportes de hoy (un registro de hoy puede haberse sumado a un lote de días atrás)
  const aportesHoy = (aportes.data ?? []).filter((a) => a.fecha === hoy)
  const deHoy = aportes.data
    ? [...new Set(aportesHoy.map((a) => a.lote_id))].map((id) => (lotes.data ?? []).find((l) => l.id === id)).filter((l): l is Lote => !!l)
        .map((l) => ({ l, hoy: aportesHoy.filter((a) => a.lote_id === l.id).reduce((t, a) => t + a.cantidad, 0) }))
    : (lotes.data ?? []).filter((l) => l.fecha_fabricacion === hoy).map((l) => ({ l, hoy: l.cantidad }))
  const totalHoy = deHoy.reduce((a, x) => a + x.hoy, 0)
  const candidatos = sabor ? lotesParaSumar(lotes.data ?? [], sabor.id, hoy) : []
  const destinoLote = candidatos.find((l) => l.id === destino) ?? null
  const nombre = (id: string) => todos.find((s) => s.id === id)

  const puede = !!sabor && !!vence && qty > 0 && enLinea && !guardando

  async function registrar() {
    if (!puede || !sabor || bloqueo.current) return
    bloqueo.current = true
    setGuardando(true)
    setError(null)
    const clave = `${sabor.id}|${qty}|${destinoLote?.id ?? 'nueva'}`
    if (intento.current?.clave !== clave) intento.current = { clave, id: uuid() }
    try {
      const { data, error: e } = destinoLote
        ? await supabase.rpc('agregar_a_lote', { p_client_id: intento.current.id, p_lote_id: destinoLote.id, p_cantidad: qty })
        : await supabase.rpc('crear_tanda', { p_client_id: intento.current.id, p_flavor_id: sabor.id, p_cantidad: qty, p_observaciones: null })
      if (e) {
        setError(/fetch|network|Load failed/i.test(e.message) ? 'No hubo conexión. No se registró nada; intenta de nuevo.' : e.message)
        return
      }
      setSumado(destinoLote ? qty : null)
      setHecho(data as Lote)
      setConfirmando(false)
      intento.current = null
      void Promise.all(['lotes', 'aportes', 'stock', 'produccion-ultima', 'proximo-lote'].map((k) => qc.invalidateQueries({ queryKey: [k] }))) // en segundo plano: el botón se libera al instante
    } catch {
      setError('No hubo conexión. No se registró nada; intenta de nuevo.')
    } finally {
      bloqueo.current = false
      setGuardando(false)
    }
  }

  function otra() { setHecho(null); setSel(null); setQty(1); setCopiado(false); setDestino(null); setSumado(null) }

  async function copiar(t: string) {
    try { await navigator.clipboard.writeText(t); setCopiado(true) } catch { setCopiado(false) }
  }

  const hechoSabor = hecho ? nombre(hecho.flavor_id) : null

  return (
    <div className="pb-[110px]">
      <div className="mt-4 flex items-center justify-between rounded-card bg-brand p-4 text-white">
        <div>
          <div className="text-[13px] font-bold text-[#DAD4F0]">Producido hoy · Principal</div>
          <div className="mt-0.5 font-display text-[34px] font-semibold leading-[1.1]">{totalHoy} helados</div>
        </div>
        <div className="rounded-2xl bg-white/[0.16] px-3.5 py-2 text-center">
          <div className="font-display text-2xl font-semibold leading-[1.1]">{deHoy.length}</div>
          <div className="text-[13px] font-bold text-[#DAD4F0]">lotes</div>
        </div>
      </div>

      {!enLinea && (
        <div className="mt-3 rounded-[18px] bg-warn-bg px-3.5 py-3 text-[13px] font-extrabold text-warn">
          Sin conexión. Para registrar producción necesitas señal: el número de lote lo asigna el servidor y no se repite.
        </div>
      )}

      <h2 className="mb-0 mt-[22px] font-display text-[21px] font-semibold">1. ¿Qué sabor hiciste?</h2>
      <div className="mt-3 grid grid-cols-3 gap-2.5">
        {sabores.map((s) => (
          <button
            key={s.id} onClick={() => { if (sel === s.id) setQty((q) => q + 1); else { setSel(s.id); setQty(1); setDestino(null) } setError(null) }}
            className="box-border flex min-h-[98px] flex-col items-center justify-center gap-1 rounded-[20px] px-2 py-2.5 text-center"
            style={{ background: s.bg, border: `3px solid ${sel === s.id ? s.dark : 'transparent'}` }}
          >
            <Glifo kind={s.kind} fruit={s.fruit} leaf={s.leaf} size={38} />
            <div className="font-display text-[13px] font-semibold leading-[1.1]">{s.label}</div>
          </button>
        ))}
      </div>

      <h2 className="mb-0 mt-[22px] font-display text-[21px] font-semibold">2. ¿Cuántos salieron?</h2>
      <div className="mt-3 rounded-card bg-white p-3.5">
        <div className="flex items-center justify-between">
          <button aria-label="Menos" onClick={() => setQty((q) => Math.max(1, q - 1))} className="h-14 w-14 rounded-full bg-brand-soft text-[28px] font-extrabold text-brand">−</button>
          <div className="text-center">
            <div className="font-display text-[48px] font-semibold leading-none">{qty}</div>
            <div className="text-[13px] font-bold text-ink2">helados</div>
          </div>
          <button aria-label="Más" onClick={() => setQty((q) => q + 1)} className="h-14 w-14 rounded-full bg-brand text-[28px] font-extrabold text-white">+</button>
        </div>
        <div className="mt-3 flex justify-center gap-2">
          {[5, 10].map((n) => (
            <button key={n} onClick={() => setQty((q) => q + n)} className="h-11 rounded-full bg-brand-soft px-[18px] text-sm font-extrabold text-brand">+{n}</button>
          ))}
        </div>
      </div>

      {sabor && candidatos.length > 0 && (
        <>
          <h2 className="mb-0 mt-[22px] font-display text-[21px] font-semibold">¿Misma mezcla o mezcla nueva?</h2>
          <div className="mt-1 text-[13px] font-bold text-ink2">Si es la misma mezcla que un lote de los últimos 14 días, súmala a ese lote para no llenar la lista.</div>
          <div className="mt-2.5 rounded-card bg-white px-3.5 py-1">
            <button onClick={() => setDestino(null)} aria-pressed={!destinoLote} className="flex min-h-[56px] w-full items-center gap-3 border-0 bg-transparent py-2 text-left">
              <span className={`flex h-6 w-6 flex-none items-center justify-center rounded-full border-2 ${!destinoLote ? 'border-brand bg-brand' : 'border-[#B8B2D0] bg-white'}`}>{!destinoLote && <span className="h-2 w-2 rounded-full bg-white" />}</span>
              <span className="flex-1"><span className="block text-[15px] font-extrabold">Mezcla nueva</span><span className="block text-[13px] font-bold text-ink2">Crea un lote nuevo</span></span>
            </button>
            {candidatos.map((l) => {
              const on = destinoLote?.id === l.id
              return (
                <button key={l.id} onClick={() => setDestino(l.id)} aria-pressed={on} className="flex min-h-[56px] w-full items-center gap-3 border-0 border-t border-line bg-transparent py-2 text-left">
                  <span className={`flex h-6 w-6 flex-none items-center justify-center rounded-full border-2 ${on ? 'border-brand bg-brand' : 'border-[#B8B2D0] bg-white'}`}>{on && <span className="h-2 w-2 rounded-full bg-white" />}</span>
                  <span className="min-w-0 flex-1"><span className="block text-[15px] font-extrabold">Misma mezcla que el lote {l.codigo}</span><span className="block text-[13px] font-bold text-ink2">Hecho {fechaLote(l.fecha_fabricacion, hoy)} · tiene {l.cantidad}</span></span>
                </button>
              )
            })}
          </div>
        </>
      )}

      <h2 className="mb-0 mt-[22px] font-display text-[21px] font-semibold">{sabor && candidatos.length > 0 ? '4' : '3'}. Así queda el lote</h2>
      <div className="mt-3 rounded-card p-4" style={{ background: sabor ? sabor.bg : '#FFFFFF', border: `2px dashed ${sabor ? sabor.dark : '#B8B2D0'}` }}>
        {sabor && destinoLote ? (
          <>
            <div className="text-[13px] font-extrabold text-[#4B4272]">Se suma a este lote (conserva su texto de bolsa)</div>
            <div className="mt-1.5 font-display text-[28px] font-semibold tracking-[0.5px]">{destinoLote.codigo}</div>
            <div className="mt-1 text-[13px] font-bold text-[#4B4272]">Tiene {destinoLote.cantidad} y quedará con {destinoLote.cantidad + qty}. La fecha de fabricación y el vencimiento no cambian.</div>
            <div className="mt-2.5 flex gap-4 text-[13px] font-bold">
              <div><div className="text-[#4B4272]">Fabricación</div>{destinoLote.fecha_fabricacion.split('-').reverse().join('/')}</div>
              <div><div className="text-[#4B4272]">Vence</div>{destinoLote.fecha_vencimiento.split('-').reverse().join('/')}</div>
            </div>
          </>
        ) : sabor && vence ? (
          <>
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-extrabold text-[#4B4272]">Texto para la bolsa (se crea solo)</div>
              <span className="rounded-full px-3 py-1 text-[13px] font-extrabold text-white" style={{ background: sabor.dark }}>Lote {proximo.data ? String(proximo.data).padStart(3, '0') : '—'}</span>
            </div>
            <div className="mt-1.5 font-display text-[28px] font-semibold tracking-[0.5px]">{codigo ?? 'Cargando…'}</div>
            <div className="mt-1 text-[13px] font-bold text-[#4B4272]">Imprímelo tal cual en la bolsa. El número definitivo se confirma al registrar.</div>
            <div className="mt-2.5 flex gap-4 text-[13px] font-bold">
              <div><div className="text-[#4B4272]">Fabricación</div>{hoy.split('-').reverse().join('/')}</div>
              <div><div className="text-[#4B4272]">Vence ({sabor.vidaMeses} meses)</div>{vence.split('-').reverse().join('/')}</div>
            </div>
          </>
        ) : (
          <div className="py-2.5 text-center text-sm font-bold text-ink2">Elige un sabor para ver el texto de la bolsa.</div>
        )}
      </div>

      {error && <div className="mt-3 rounded-[18px] bg-err-bg px-3.5 py-3 text-sm font-extrabold text-err-dark">{error}</div>}

      <h2 className="mb-0 mt-6 font-display text-[21px] font-semibold">Lotes de hoy</h2>
      <div className="mt-3 rounded-card bg-white px-3.5 py-1">
        {deHoy.length === 0 && <div className="py-5 text-center text-sm font-bold text-ink2">Aún no hay lotes hoy.</div>}
        {deHoy.map(({ l, hoy: sumaHoy }) => {
          const s = nombre(l.flavor_id)
          return (
            <div key={l.id} className="flex items-center gap-2.5 border-t border-line py-2.5 first:border-t-0">
              <div className="flex h-10 w-10 items-center justify-center rounded-[14px]" style={{ background: s?.bg }}>
                {s && <Glifo kind={s.kind} fruit={s.fruit} leaf={s.leaf} size={28} />}
              </div>
              <div className="flex-1"><div className="text-sm font-extrabold leading-[1.15]">{s?.label ?? 'Sabor'}</div><div className="text-[13px] font-bold text-ink2">{l.codigo}</div></div>
              <div className="text-right"><div className="font-display text-xl font-semibold">{sumaHoy}</div>{sumaHoy !== l.cantidad && <div className="text-[13px] font-bold text-ink2">de {l.cantidad} en el lote</div>}</div>
            </div>
          )
        })}
      </div>
      <button onClick={verLotes} className="mt-3 block h-[50px] w-full rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Ver todos los lotes</button>

      <div className="fixed inset-x-0 bottom-[84px] z-10 rounded-t-[28px] bg-white px-4 pb-3 pt-3.5 shadow-[0_-4px_20px_rgba(43,33,82,0.1)] lg:bottom-0 lg:left-[250px]">
        <button onClick={() => { setError(null); setConfirmando(true) }} disabled={!puede} className={`h-[60px] w-full rounded-[20px] text-[17px] font-extrabold text-white ${puede ? 'bg-brand' : 'bg-[#B8B2D0]'}`}>
          {guardando ? 'Registrando…' : sabor ? (destinoLote ? `Sumar ${qty} de ${sabor.label} al lote` : `Registrar ${qty} de ${sabor.label}`) : 'Registrar producción'}
        </button>
      </div>

      {confirmando && sabor && !hecho && (
        <Hoja onClose={() => { if (!guardando) setConfirmando(false) }}>
          <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">Confirmar producción</h2>
          <div className="mt-2 rounded-[18px] bg-brand-soft px-3.5 py-3 text-[15px] font-bold leading-[1.45] text-[#3A2D70]">
            {destinoLote
              ? <>Vas a sumar <b>{qty}</b> de {sabor.label} al lote <b>{destinoLote.codigo}</b>. Pasa de {destinoLote.cantidad} a <b>{destinoLote.cantidad + qty}</b>.</>
              : <>Vas a registrar <b>{qty} {qty === 1 ? 'helado' : 'helados'}</b>: {qty} de {sabor.label}.</>}
          </div>
          {destinoLote && <div className="mt-2.5 text-[13px] font-bold text-ink2">Suma {qty} al stock de Principal. El lote conserva su texto de bolsa, su fabricación ({fechaLote(destinoLote.fecha_fabricacion, hoy)}) y su vencimiento ({fechaLote(destinoLote.fecha_vencimiento, hoy)}).</div>}
          {!destinoLote && codigo && <div className="mt-2.5 text-[13px] font-bold text-ink2">Lote <b className="text-ink">{codigo}</b> · suma {qty} al stock de Principal.</div>}
          {!enLinea && <div className="mt-2.5 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">Sin conexión: para registrar producción necesitas señal.</div>}
          {error && <div role="alert" className="mt-2.5 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold leading-[1.4] text-err-dark">{error}</div>}
          <div className="mt-4 flex gap-2.5">
            <button onClick={() => setConfirmando(false)} disabled={guardando} className="h-14 flex-1 rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Volver</button>
            <button onClick={registrar} disabled={!puede} className={`h-14 flex-[2] rounded-[20px] text-[17px] font-extrabold text-white ${puede ? 'bg-brand' : 'bg-[#B8B2D0]'}`}>{guardando ? 'Registrando…' : destinoLote ? 'Sumar al lote' : 'Confirmar'}</button>
          </div>
        </Hoja>
      )}

      {hecho && (
        <Hoja onClose={otra}>
          <div className="pt-4 text-center">
            <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
            </div>
            <h2 className="mb-0 mt-3.5 font-display text-2xl font-semibold">¡Producción registrada!</h2>
            <div className="mt-1.5 text-sm font-bold text-ink2">{sumado ? `Sumaste ${sumado} de ${hechoSabor?.label}: el lote ahora tiene ${hecho.cantidad}` : `${hecho.cantidad} helados de ${hechoSabor?.label}`}</div>
            <div className="mt-2.5 font-display text-2xl font-semibold text-brand">{hecho.codigo}</div>
            <div className="mt-1 text-[13px] font-bold text-ink2">{sumado ? 'Sigue el mismo texto de bolsa. Ya suma al stock de Principal.' : 'Imprime este texto en la bolsa. Ya suma al stock de Principal.'}</div>
            <button onClick={() => copiar(hecho.codigo)} className="mt-3 h-11 rounded-full bg-brand-soft px-5 text-sm font-extrabold text-brand">{copiado ? 'Copiado' : 'Copiar texto'}</button>
            <button onClick={otra} className="mt-4 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Registrar otra</button>
          </div>
        </Hoja>
      )}
    </div>
  )
}
