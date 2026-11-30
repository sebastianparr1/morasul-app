import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../auth/AuthContext'
import { supabase } from '../lib/supabase'
import { encolar, reintentar, useCola, type ItemConteo } from '../lib/cola'
import { useEnviosPendientes, useSabores, useStockMap } from '../lib/datos'
import { useLotes } from '../lib/lotes'
import { fechaCorta, hoyBogota } from '../lib/fechas'
import { uuid } from '../lib/formato'
import { sedesDe, type Sede } from '../lib/permisos'
import { useEnLinea } from '../lib/useEnLinea'
import Estado from '../components/Estado'
import Campana from '../components/Campana'
import Glifo from '../components/Glifo'
import { Hoja } from '../components/Hoja'
import { EstadoEnvio } from './ventas/Vender'

type Modo = 'viernes' | 'inicial'
interface Fila { c: number; e: number; lote?: string | null } // contado, esperado congelado al contar, lote más viejo
const BORRADOR = 'morasul-conteo-borrador'
const nombreSede = (s: Sede) => (s === 'gacha' ? 'Gacha' : 'Principal')

const leerBorrador = (clave: string, hoy: string): Record<string, Fila> => {
  try { const b = JSON.parse(localStorage.getItem(BORRADOR) ?? '{}'); return b.fecha === hoy ? (b.conteos?.[clave] ?? {}) : {} } catch { return {} }
}
const guardarBorrador = (clave: string, hoy: string, filas: Record<string, Fila>) => {
  try {
    const b = JSON.parse(localStorage.getItem(BORRADOR) ?? '{}')
    const base = b.fecha === hoy ? b : { fecha: hoy, conteos: {} }
    base.conteos = { ...base.conteos, [clave]: filas }
    localStorage.setItem(BORRADOR, JSON.stringify(base))
  } catch { /* sin almacenamiento */ }
}

export default function Conteo() {
  const { perfil } = useAuth()
  const enLinea = useEnLinea()
  const { sabores } = useSabores()
  const { mapa: stock } = useStockMap()
  const lotes = useLotes()
  const pendientes = useEnviosPendientes()
  const { items } = useCola()
  const hoy = hoyBogota()
  const esAdmin = perfil!.rol === 'admin'
  const sedes = sedesDe(perfil!.rol)

  const [modo, setModo] = useState<Modo>('viernes')
  const [sede, setSede] = useState<Sede>(sedes.includes('gacha') ? 'gacha' : sedes[0])
  const clave = `${modo}|${sede}`
  // El borrador va ligado a su modo+sede: al cambiar de sede se lee el suyo, y se guarda al editar (no en un efecto)
  const [borr, setBorr] = useState<{ clave: string; filas: Record<string, Fila> }>(() => ({ clave, filas: leerBorrador(clave, hoy) }))
  const filas = borr.clave === clave ? borr.filas : leerBorrador(clave, hoy)
  const setFilas = (v: Record<string, Fila> | ((f: Record<string, Fila>) => Record<string, Fila>)) => {
    const nuevo = typeof v === 'function' ? v(filas) : v
    guardarBorrador(clave, hoy, nuevo)
    setBorr({ clave, filas: nuevo })
  }
  const [pideLote, setPideLote] = useState<string | null>(null)
  const [revisando, setRevisando] = useState(false)
  const [entiendo, setEntiendo] = useState(false)
  const [hecho, setHecho] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [guardando, setGuardando] = useState(false)
  const t = useRef(0)
  const bloqueo = useRef(false)
  useEffect(() => () => window.clearTimeout(t.current), [])
  const aviso = (m: string) => { setMsg(m); window.clearTimeout(t.current); t.current = window.setTimeout(() => setMsg(''), 2200) }

  useEffect(() => { setEntiendo(false) }, [clave])

  const sistema = (id: string) => stock.get(`${id}|${sede}`) ?? 0
  const filaDe = (id: string) => filas[id]
  const mostrado = (id: string) => filaDe(id)?.c ?? sistema(id)
  const esperadoDe = (id: string) => filaDe(id)?.e ?? sistema(id)
  const total = sabores.length
  const hechas = sabores.filter((s) => filas[s.id] !== undefined)
  const diferencias = hechas.filter((s) => filas[s.id].c !== filas[s.id].e)
  const completo = hechas.length === total && total > 0
  const itemHecho = items.find((i): i is ItemConteo => i.id === hecho && i.tipo === 'conteo') ?? null
  const enCamino = (pendientes.data ?? []).reduce((a, e) => a + e.reception_items.reduce((x, i) => x + i.quantity_sent, 0), 0)

  const poner = (id: string, c: number) => setFilas((f) => ({ ...f, [id]: { ...f[id], c: Math.max(0, Math.floor(c) || 0), e: f[id]?.e ?? sistema(id) } }))
  const lotesDe = (flavorId: string) => (lotes.data ?? []).filter((l) => l.flavor_id === flavorId && l.estado === 'activo').slice(0, 12)

  function revisar() {
    if (hechas.length === 0) return aviso('Cuenta al menos un sabor')
    if (!completo) return aviso(`Faltan ${total - hechas.length} sabores por contar`)
    setEntiendo(false); setRevisando(true)
  }

  async function enviar() {
    if (!perfil || bloqueo.current) return
    bloqueo.current = true
    setGuardando(true)
    const id = uuid()
    await encolar({
      tipo: 'conteo', id, creado: Date.now(), estado: 'por_enviar', usuarioId: perfil.userId, usuario: perfil.nombre, sede, modo,
      lineas: sabores.map((s) => ({ flavor_id: s.id, label: s.label, esperado: filas[s.id].e, contado: filas[s.id].c, loteId: filas[s.id].lote ?? null })),
    })
    setFilas({}); setRevisando(false); setHecho(id); setGuardando(false)
    bloqueo.current = false
  }

  const anteriores = useQuery({
    queryKey: ['conteos', 'lista'],
    queryFn: async () => {
      const { data, error } = await supabase.from('conteos').select('id, fecha, sede, tipo, creado_en, conteo_items(esperado, contado)').order('creado_en', { ascending: false }).limit(8)
      if (error) throw new Error(error.message)
      return (data ?? []) as unknown as { id: string; fecha: string; sede: Sede; tipo: Modo; creado_en: string; conteo_items: { esperado: number; contado: number }[] }[]
    },
  })

  const viernes = useMemo(() => { const [y, m, d] = hoy.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 5 }, [hoy])
  const fechaLarga = useMemo(() => {
    const [y, m, d] = hoy.split('-').map(Number)
    const s = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(Date.UTC(y, m - 1, d)))
    return s.charAt(0).toUpperCase() + s.slice(1)
  }, [hoy])
  const inicial = modo === 'inicial'
  const listoParaEnviar = !guardando && (!inicial || entiendo)

  const seg = (a: boolean) => `flex-1 rounded-2xl text-[15px] font-extrabold ${a ? 'bg-brand text-white' : 'bg-transparent text-brand'}`

  return (
    <div className="pb-[120px]">
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1">
          <div className="text-[13px] font-bold text-ink2">{fechaLarga}</div>
          <h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">{inicial ? 'Conteo inicial' : 'Conteo semanal'}</h1>
        </div>
        <Estado />
        <Campana />
      </div>

      {esAdmin && (
        <div className="mt-3.5 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">
          <button onClick={() => setModo('viernes')} className={`h-11 ${seg(!inicial)}`}>Conteo del viernes</button>
          <button onClick={() => setModo('inicial')} className={`h-11 ${seg(inicial)}`}>Conteo inicial</button>
        </div>
      )}

      {inicial ? (
        <div className="mt-3.5 rounded-[20px] bg-err-bg px-3.5 py-3 text-[13px] font-extrabold leading-[1.4] text-err-dark">
          Conteo inicial: fija el inventario de {nombreSede(sede)} con lo que cuentes, sabor por sabor, para arrancar la nueva etapa de cero. No genera alertas de diferencia y queda anotado como "Conteo inicial, nueva etapa". Cuenta lo que hay en el congelador; no cuentes lo que va en camino.
        </div>
      ) : (
        <div className="mt-3.5 rounded-[20px] bg-warn-bg px-3.5 py-3 text-[13px] font-extrabold leading-[1.35] text-warn">
          {viernes ? 'Hoy es viernes de conteo. Cuenta lo que hay en el congelador y dinos cuál es el lote más viejo de cada sabor.' : 'El conteo se hace los viernes. Si lo necesitas, puedes hacerlo hoy: cuenta lo que hay en el congelador y dinos cuál es el lote más viejo de cada sabor.'}
        </div>
      )}

      {sedes.length > 1 && (
        <div className="mt-3.5 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">
          {(['gacha', 'principal'] as Sede[]).map((s) => <button key={s} onClick={() => setSede(s)} className={`h-11 ${seg(sede === s)}`}>{nombreSede(s)}</button>)}
        </div>
      )}

      {enCamino > 0 && (
        <div className="mt-3 rounded-[18px] bg-brand-soft px-3.5 py-3 text-[13px] font-extrabold text-[#3A2D70]">
          Hay {enCamino} helados en camino a Gacha. No los cuentes en ninguna sede: ya salieron de Principal y todavía no llegan.
        </div>
      )}

      <div className="mt-3.5 rounded-card bg-brand px-4 py-3.5 text-white">
        <div className="flex items-baseline justify-between">
          <div className="font-display text-[22px] font-semibold">{hechas.length} de {total} sabores</div>
          <div className="text-[13px] font-bold text-[#DAD4F0]">{nombreSede(sede)}</div>
        </div>
        <div className="mt-2.5 h-2.5 rounded-[5px] bg-white/20"><div className="h-2.5 rounded-[5px] bg-white" style={{ width: `${total ? Math.round((hechas.length / total) * 100) : 0}%` }} /></div>
      </div>

      <div className="mt-3.5">
        {sabores.map((s) => {
          const f = filaDe(s.id)
          const hecho = f !== undefined
          const sys = esperadoDe(s.id)
          const dif = hecho ? f.c - f.e : 0
          const lote = f?.lote
          const loteTexto = lote === undefined ? 'Lote más viejo: elegir' : lote === null ? 'Lote más viejo: no sé' : `Lote más viejo: ${lotes.data?.find((l) => l.id === lote)?.codigo ?? '—'}`
          return (
            <div key={s.id} className="mb-2.5 rounded-[22px] bg-white px-3.5 py-3" style={{ border: `2px solid ${hecho ? (dif === 0 ? '#BFE3A6' : '#F1C779') : 'transparent'}` }}>
              <div className="flex items-center gap-2.5">
                <div className="flex h-11 w-11 items-center justify-center rounded-[14px]" style={{ background: s.bg }}><Glifo kind={s.kind} fruit={s.fruit} leaf={s.leaf} size={30} /></div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-extrabold leading-[1.15]">{s.label}</div>
                  <div className="text-[13px] font-bold text-ink2">El sistema dice: {sys}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button aria-label="Menos" onClick={() => poner(s.id, mostrado(s.id) - 1)} className="h-11 w-11 rounded-full bg-brand-soft text-xl font-extrabold text-brand">−</button>
                  <input
                    aria-label={`Contado de ${s.label}`} inputMode="numeric" value={hecho ? String(f.c) : String(sistema(s.id))}
                    onChange={(e) => poner(s.id, parseInt(e.target.value.replace(/\D/g, '') || '0', 10))} onFocus={(e) => e.target.select()}
                    className={`box-border h-11 w-[52px] rounded-xl border-2 border-lila bg-white text-center font-display text-[22px] font-semibold outline-none ${hecho ? 'text-ink' : 'text-[#9C97B5]'}`}
                  />
                  <button aria-label="Más" onClick={() => poner(s.id, mostrado(s.id) + 1)} className="h-11 w-11 rounded-full bg-brand text-xl font-extrabold text-white">+</button>
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <button onClick={() => poner(s.id, sistema(s.id))} className={`h-11 rounded-full px-3.5 text-[13px] font-extrabold ${hecho && dif === 0 ? 'bg-ok text-white' : 'bg-brand-soft text-brand'}`}>{hecho && dif === 0 ? '✓ Coincide' : 'Coincide'}</button>
                {!inicial && (
                  <button onClick={() => setPideLote(s.id)} className="h-11 min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap rounded-full border-2 border-dashed border-[#B8B2D0] bg-white px-3 text-left text-[13px] font-extrabold text-brand">{loteTexto}</button>
                )}
              </div>
              {hecho && dif !== 0 && (
                <div className="mt-2 rounded-xl px-2.5 py-1.5 text-[13px] font-extrabold" style={{ background: dif < 0 ? '#FDE0DD' : '#FFF1D6', color: dif < 0 ? '#8C1D18' : '#7A4A00' }}>
                  {dif < 0 ? `Faltan ${Math.abs(dif)} respecto al sistema` : `Sobran ${dif} respecto al sistema`}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <h2 className="mb-0 mt-6 font-display text-xl font-semibold">Conteos anteriores</h2>
      <div className="mt-2.5 rounded-card bg-white px-3.5 py-1">
        {items.flatMap((i) => (i.tipo === 'conteo' && i.estado !== 'enviada' ? [i] : [])).map((i) => (
          <div key={i.id} className="border-t border-line py-3 first:border-t-0">
            <div className="flex items-center justify-between"><div className="text-[15px] font-extrabold">Hoy · {nombreSede(i.sede)}{i.modo === 'inicial' ? ' · inicial' : ''}</div>
              <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-extrabold ${i.estado === 'error' ? 'bg-err-bg text-err-dark' : 'bg-warn-bg text-warn'}`}>{i.estado === 'error' ? 'No se pudo enviar' : 'Por enviar'}</span></div>
            {i.estado === 'error' && <div className="mt-1 text-[13px] font-bold text-err-dark">{i.error} <button onClick={() => reintentar(i.id)} className="ml-1 h-11 rounded-full bg-brand px-4 text-[13px] font-extrabold text-white">Reintentar</button></div>}
          </div>
        ))}
        {(anteriores.data ?? []).map((c) => {
          const n = c.conteo_items.filter((x) => x.contado !== x.esperado).length
          return (
            <div key={c.id} className="flex items-center justify-between border-t border-line py-3 first:border-t-0">
              <div><div className="text-[15px] font-extrabold">{fechaCorta(c.fecha)} · {nombreSede(c.sede)}</div><div className="text-[13px] font-bold text-ink2">{c.tipo === 'inicial' ? 'Conteo inicial, nueva etapa' : n === 0 ? 'Todo coincidió' : `${n} ${n === 1 ? 'diferencia' : 'diferencias'} ajustadas`}</div></div>
              <span className="text-[13px] font-extrabold text-ink2">{c.conteo_items.length} sabores</span>
            </div>
          )
        })}
        {anteriores.data && anteriores.data.length === 0 && <div className="py-5 text-center text-sm font-bold text-ink2">Aún no hay conteos.</div>}
      </div>

      <div className="fixed inset-x-0 bottom-[84px] z-10 rounded-t-[28px] bg-white px-4 pb-3 pt-3.5 shadow-[0_-4px_20px_rgba(43,33,82,0.1)] lg:bottom-0 lg:left-[250px]">
        <button onClick={revisar} className={`h-[60px] w-full rounded-[20px] text-[17px] font-extrabold text-white ${hechas.length > 0 ? (inicial ? 'bg-err' : 'bg-brand') : 'bg-[#B8B2D0]'}`}>
          {completo ? (inicial ? 'Revisar el conteo inicial' : 'Revisar y enviar el conteo') : `Revisar conteo (${hechas.length} de ${total})`}
        </button>
      </div>

      {msg && <div className="fixed inset-x-4 bottom-[176px] z-40 mx-auto max-w-[420px] rounded-2xl bg-ink px-4 py-3 text-center text-[13px] font-extrabold text-white lg:bottom-24">{msg}</div>}

      {pideLote && (
        <Hoja onClose={() => setPideLote(null)}>
          <h2 className="mb-0 mt-3.5 font-display text-[21px] font-semibold">Lote más viejo de {sabores.find((s) => s.id === pideLote)?.label}</h2>
          <div className="mt-1 text-[13px] font-bold text-ink2">Mira la etiqueta de la bolsa más antigua que tengas. Sirve para controlar los vencimientos.</div>
          <div className="mt-2 max-h-[330px] overflow-y-auto">
            {lotesDe(pideLote).map((l) => {
              const sel = filas[pideLote]?.lote === l.id
              return (
                <button key={l.id} onClick={() => { setFilas((f) => ({ ...f, [pideLote]: { c: f[pideLote]?.c ?? sistema(pideLote), e: f[pideLote]?.e ?? sistema(pideLote), lote: l.id } })); setPideLote(null) }}
                  className={`mt-1.5 flex w-full items-center justify-between rounded-2xl px-3 py-3.5 text-left ${sel ? 'bg-brand text-white' : 'bg-brand-soft text-ink'}`}>
                  <span className="font-display text-[17px] font-semibold">{l.codigo}</span><span className="text-[13px] font-bold">hecho {fechaCorta(l.fecha_fabricacion)}</span>
                </button>
              )
            })}
            {lotesDe(pideLote).length === 0 && <div className="py-4 text-center text-sm font-bold text-ink2">No hay lotes registrados de este sabor.</div>}
          </div>
          <button onClick={() => { setFilas((f) => ({ ...f, [pideLote]: { c: f[pideLote]?.c ?? sistema(pideLote), e: f[pideLote]?.e ?? sistema(pideLote), lote: null } })); setPideLote(null) }}
            className="mt-2.5 h-12 w-full rounded-2xl border-2 border-[#B8B2D0] bg-white text-sm font-extrabold text-ink2">No hay de este sabor / no sé</button>
        </Hoja>
      )}

      {revisando && (
        <Hoja onClose={() => setRevisando(false)}>
          <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">{inicial ? `Fijar el inventario de ${nombreSede(sede)}` : `Revisa el conteo de ${nombreSede(sede)}`}</h2>
          {inicial ? (
            <>
              <div className="mt-2 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold leading-[1.4] text-err-dark">Esto reemplaza el inventario de {nombreSede(sede)} por lo que contaste, sin avisar diferencias. Queda anotado como "Conteo inicial, nueva etapa" y marca el inicio de la etapa para el recaudo.</div>
              <div className="mt-1.5 max-h-[260px] overflow-y-auto">
                {sabores.map((s) => (
                  <div key={s.id} className="flex items-center justify-between border-t border-line py-2 text-sm font-bold"><span>{s.label} <span className="text-[13px] text-ink2">(sistema {filas[s.id].e})</span></span><span className="font-display text-lg font-semibold">{filas[s.id].c}</span></div>
                ))}
              </div>
              <button onClick={() => setEntiendo((v) => !v)} className={`mt-2.5 flex h-12 w-full items-center gap-2.5 rounded-2xl border-2 px-3.5 text-left text-sm font-extrabold ${entiendo ? 'border-err bg-err-bg text-err-dark' : 'border-lila bg-white text-ink2'}`}>
                <span className={`flex h-6 w-6 items-center justify-center rounded-md border-2 ${entiendo ? 'border-err bg-err text-white' : 'border-lila'}`}>{entiendo ? '✓' : ''}</span>Entiendo que esto fija el inventario de {nombreSede(sede)}
              </button>
            </>
          ) : diferencias.length === 0 ? (
            <div className="mt-3 rounded-2xl bg-ok-bg px-3.5 py-3.5 text-sm font-extrabold text-[#2F5A12]">Todo coincide con el sistema. No hay ajustes.</div>
          ) : (
            <>
              <div className="mt-1.5 text-[13px] font-bold text-ink2">Estas diferencias se aplican solas al stock y queda anotado quién contó y cuándo:</div>
              <div className="mt-1.5 max-h-[260px] overflow-y-auto">
                {diferencias.map((s) => {
                  const d = filas[s.id].c - filas[s.id].e
                  return (
                    <div key={s.id} className="flex items-center justify-between border-t border-line py-2.5 text-sm font-bold"><span>{s.label} <span className="text-[13px] text-ink2">({filas[s.id].e} → {filas[s.id].c})</span></span><span className="font-display text-lg font-semibold" style={{ color: d < 0 ? '#B3261E' : '#2E7D1E' }}>{d > 0 ? '+' : ''}{d}</span></div>
                  )
                })}
              </div>
              <div className="mt-3 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">Al enviar, se le avisa al admin de las diferencias.</div>
            </>
          )}
          {!enLinea && <div className="mt-2.5 rounded-[14px] bg-brand-soft px-3 py-2.5 text-[13px] font-extrabold text-[#3A2D70]">Sin señal: se guarda en el celular y se envía sola cuando vuelva.</div>}
          <div className="mt-4 flex gap-2.5">
            <button onClick={() => setRevisando(false)} className="h-14 flex-1 rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Volver</button>
            <button onClick={enviar} disabled={!listoParaEnviar} className={`h-14 flex-[2] rounded-[20px] text-[17px] font-extrabold text-white ${listoParaEnviar ? (inicial ? 'bg-err' : 'bg-brand') : 'bg-[#B8B2D0]'}`}>{inicial ? 'Fijar inventario' : 'Enviar conteo'}</button>
          </div>
        </Hoja>
      )}

      {itemHecho && (
        <Hoja onClose={() => setHecho(null)}>
          <div className="pt-4 text-center">
            <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
            </div>
            <h2 className="mb-0 mt-3.5 font-display text-2xl font-semibold">{itemHecho.modo === 'inicial' ? '¡Inventario fijado!' : '¡Conteo guardado!'}</h2>
            <div className="mt-1.5 text-sm font-bold text-ink2">
              {itemHecho.modo === 'inicial'
                ? `${nombreSede(itemHecho.sede)} arranca la nueva etapa con ${itemHecho.lineas.reduce((a, l) => a + l.contado, 0)} helados contados.`
                : (() => { const n = itemHecho.lineas.filter((l) => l.contado !== l.esperado).length; return n === 0 ? 'Todo coincidió. No hubo ajustes.' : `${n} ${n === 1 ? 'ajuste aplicado' : 'ajustes aplicados'} en ${nombreSede(itemHecho.sede)} y se avisa al admin.` })()}
            </div>
            <EstadoEnvio estado={itemHecho.estado} error={itemHecho.error} enLinea={enLinea} onReintentar={() => reintentar(itemHecho.id)} />
            <button onClick={() => setHecho(null)} className="mt-5 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Listo</button>
          </div>
        </Hoja>
      )}
    </div>
  )
}

