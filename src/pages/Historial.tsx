import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useSabores, useStock } from '../lib/datos'
import { fechaBogota, fechaCorta, horaBogota, hoyBogota, sumarDias } from '../lib/fechas'
import { money } from '../lib/formato'
import { esEliminacion, useReporte } from '../lib/reporte'
import { useEnLinea } from '../lib/useEnLinea'
import { Cerrar, Hoja } from '../components/Hoja'
import Estado from '../components/Estado'
import Campana from '../components/Campana'

type Tipo = 'venta' | 'prod' | 'envio' | 'ajuste'
interface Mov {
  tipo: Tipo; id: string; cuando: string; sede: 'principal' | 'gacha'; titulo: string; detalle: string
  valor: number; unidad: '$' | 'u'; por: string | null; corregido: boolean; con_descuento?: boolean; con_excepcion?: boolean; flavor_id?: string; antes?: number; despues?: number
}
const T: Record<Tipo, { label: string; short: string; bg: string; fg: string; dot: string }> = {
  venta: { label: 'Ventas', short: 'Venta', bg: '#CDC6E4', fg: '#3B3066', dot: '#4A388E' },
  prod: { label: 'Producción', short: 'Prod.', bg: '#DDF0C2', fg: '#2F5A12', dot: '#4F7F1A' },
  envio: { label: 'Envíos', short: 'Envío', bg: '#D6E4F7', fg: '#1F4A80', dot: '#2F6DB5' },
  ajuste: { label: 'Ajustes', short: 'Ajuste', bg: '#FFE3B8', fg: '#7A4A00', dot: '#C77A12' },
}
const nomSede = (s: string) => (s === 'gacha' ? 'Gacha' : 'Principal')
const fmt = (m: Mov) => (m.unidad === '$' ? money(m.valor) : `${m.valor} u.`)
const cuando = (ts: string) => { const ms = new Date(ts).getTime(); return `${fechaCorta(fechaBogota(ms))}, ${horaBogota(ms)}` }
const RAZONES = ['Conteo', 'Se dañó', 'Error al registrar', 'Otro']
const RANGOS = [['7 días', 6], ['30 días', 29], ['90 días', 89]] as const

export default function Historial() {
  const hoy = hoyBogota()
  const enLinea = useEnLinea()
  const qc = useQueryClient()
  const { todos, sabores } = useSabores()
  const stock = useStock()
  const [vista, setVista] = useState<'mov' | 'cor'>('mov')
  const [rango, setRango] = useState(29)
  const [tipo, setTipo] = useState<'all' | Tipo>('all')
  const [sede, setSede] = useState<'all' | 'principal' | 'gacha'>('all')
  const [sel, setSel] = useState<Mov | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const desde = sumarDias(hoy, -rango)

  const mov = useQuery({
    queryKey: ['historial-mov', desde, hoy],
    enabled: vista === 'mov',
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('historial_movimientos', { p_desde: desde, p_hasta: hoy })
      if (error) throw new Error(error.message)
      return data as { movimientos: Mov[]; usuarios: Record<string, string> }
    },
  })
  const cor = useReporte(desde, hoy, vista === 'cor')
  const usuario = (id: string | null) => (id && (mov.data?.usuarios[id] ?? cor.data?.usuarios[id])) || '—'
  const label = (id?: string) => todos.find((s) => s.id === id)?.label ?? 'Sabor'

  const filas = useMemo(() => (mov.data?.movimientos ?? []).filter((m) => (tipo === 'all' || m.tipo === tipo) && (sede === 'all' || m.sede === sede)), [mov.data, tipo, sede])
  const titulo = (m: Mov) => (m.tipo === 'prod' ? label(m.flavor_id) : m.tipo === 'ajuste' ? `${label(m.flavor_id)}: ${m.antes} → ${m.despues}` : m.titulo)

  const aviso = (t: string) => { setMsg(t); setTimeout(() => setMsg(null), 2400) }

  // ----- ajuste de stock -----
  const [ajOpen, setAjOpen] = useState(false)
  const [aSede, setASede] = useState<'principal' | 'gacha'>('principal')
  const [aF, setAF] = useState<string | null>(null)
  const [aVal, setAVal] = useState<number | null>(null)
  const [aRazon, setARazon] = useState<string | null>(null)
  const [aOtro, setAOtro] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [errAj, setErrAj] = useState<string | null>(null)
  const sistema = (f: string | null, s: string) => Number(stock.data?.find((x) => x.flavor_id === f && x.sede === s)?.quantity_disponible ?? 0)
  const fAj = aF ?? sabores[0]?.id ?? null
  const sis = sistema(fAj, aSede)
  const val = aVal ?? sis
  const motivo = aRazon === 'Otro' ? aOtro.trim() : aRazon
  const puede = !!fAj && !!motivo && val !== sis && enLinea && !guardando

  async function guardarAjuste() {
    if (!puede || !fAj || !motivo) return
    setGuardando(true); setErrAj(null)
    const { error } = await supabase.rpc('ajustar_stock', { p_sede: aSede, p_flavor_id: fAj, p_nuevo: val, p_motivo: motivo })
    setGuardando(false)
    if (error) { setErrAj(error.message); return }
    setAjOpen(false)
    await Promise.all([qc.invalidateQueries({ queryKey: ['stock'] }), qc.invalidateQueries({ queryKey: ['reporte'] }), qc.invalidateQueries({ queryKey: ['historial-mov'] })])
    aviso('Ajuste guardado y anotado.')
  }
  function abrirAjuste() { setAF(null); setAVal(null); setARazon(null); setAOtro(''); setErrAj(null); setAjOpen(true) }

  const seg = (a: boolean, h = 'h-11') => `${h} flex-1 rounded-[14px] text-sm font-extrabold ${a ? 'bg-brand text-white' : 'bg-transparent text-brand'}`
  const au = cor.data?.auditoria
  const lab = useMemo(() => Object.fromEntries(todos.map((s) => [s.id, s.label])), [todos])
  const lineas = (s: { lineas: { flavor_id: string; quantity: number }[] }) => s.lineas.map((l) => `${l.quantity} ${lab[l.flavor_id] ?? 'Sabor'}`).join(', ') || '—'
  const Bloque = ({ t, n, vacio, children }: { t: string; n: number; vacio: string; children: React.ReactNode }) => (
    <>
      <h2 className="mb-0 mt-5 font-display text-xl font-semibold">{t}</h2>
      {n === 0 ? <div className="mt-2 rounded-card bg-white px-4 py-4 text-sm font-bold text-ink2">{vacio}</div> : children}
    </>
  )
  const Tarjeta = ({ children }: { children: React.ReactNode }) => <div className="mt-2 rounded-[20px] bg-white px-3.5 py-3 text-[13px] font-bold leading-[1.45] text-ink2">{children}</div>

  let ultimoDia = ''
  return (
    <div className="pb-6">
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1"><div className="text-[13px] font-bold text-ink2">Todo lo que ha pasado</div><h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Historial</h1></div>
        <Estado />
        <Campana />
      </div>

      <div className="mt-4 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">
        <button onClick={() => setVista('mov')} className={seg(vista === 'mov')}>Movimientos</button>
        <button onClick={() => setVista('cor')} className={seg(vista === 'cor')}>Correcciones</button>
      </div>

      <div className="mt-2.5 flex gap-1.5 rounded-2xl bg-[#D8DCE8] p-1">
        {RANGOS.map(([t, n]) => <button key={n} onClick={() => setRango(n)} className={seg(rango === n, 'h-10')}>{t}</button>)}
      </div>

      {!enLinea && !(vista === 'mov' ? mov.data : cor.data) && <div className="mt-3 rounded-card bg-warn-bg px-4 py-5 text-center text-[15px] font-extrabold text-warn">Sin conexión. El historial necesita señal.</div>}

      {vista === 'mov' && (
        <>
          <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
            {([['all', 'Todo', '#2B2152'], ...(Object.keys(T) as Tipo[]).map((k) => [k, T[k].label, T[k].dot])] as [string, string, string][]).map(([id, l, dot]) => (
              <button key={id} onClick={() => setTipo(id as 'all' | Tipo)} className={`flex h-11 flex-none items-center gap-1.5 rounded-full px-3.5 text-[13px] font-extrabold ${tipo === id ? 'bg-brand text-white' : 'bg-white text-ink'}`}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: dot }} />{l}
              </button>
            ))}
          </div>
          <div className="mt-2.5 flex gap-1.5 rounded-2xl bg-[#D8DCE8] p-1">
            {([['all', 'Ambas sedes'], ['principal', 'Principal'], ['gacha', 'Gacha']] as const).map(([k, l]) => <button key={k} onClick={() => setSede(k)} className={seg(sede === k, 'h-10')}>{l}</button>)}
          </div>

          {mov.isPending && enLinea && <div className="mt-3 h-40 animate-pulse rounded-card bg-[#DCD8EC]" />}
          {mov.isError && <div className="mt-3 rounded-[18px] bg-err-bg px-3.5 py-3 text-sm font-extrabold text-err-dark">No se pudo cargar: {(mov.error as Error).message}</div>}
          {filas.map((m) => {
            const dia = fechaBogota(new Date(m.cuando).getTime())
            const nuevo = dia !== ultimoDia; ultimoDia = dia
            const t = T[m.tipo]
            return (
              <div key={`${m.tipo}${m.id}`}>
                {nuevo && <div className="mx-1 mb-2 mt-[18px] font-display text-base font-semibold text-ink2">{dia === hoy ? `Hoy · ${fechaCorta(dia)}` : fechaCorta(dia)}</div>}
                <button onClick={() => setSel(m)} className="mb-2 flex w-full items-center gap-3 rounded-[20px] bg-white px-3.5 py-3 text-left">
                  <div className="flex h-11 w-11 flex-none items-center justify-center rounded-[14px] font-display text-[13px] font-semibold" style={{ background: t.bg, color: t.fg }}>{t.short}</div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-extrabold leading-[1.15]">{titulo(m)}</div>
                    <div className="text-[13px] font-bold text-ink2">{m.detalle}</div>
                    <div className="text-[13px] font-bold text-ink2">{horaBogota(new Date(m.cuando).getTime())} · {nomSede(m.sede)} · {usuario(m.por)}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-display text-lg font-semibold">{fmt(m)}</div>
                    {m.corregido && <div className="mt-1 inline-block rounded-full bg-[#FFF1D6] px-2 py-0.5 text-[13px] font-extrabold text-[#7A4A00]">Corregido</div>}
                    {m.con_descuento && <div className="ml-1.5 mt-1 inline-block rounded-full bg-[#FFE3C2] px-2 py-0.5 text-[13px] font-extrabold text-[#8A4B00]">Descuento</div>}
                    {m.con_excepcion && <div className="ml-1.5 mt-1 inline-block rounded-full bg-[#FFE3C2] px-2 py-0.5 text-[13px] font-extrabold text-[#8A4B00]">Precio especial</div>}
                  </div>
                </button>
              </div>
            )
          })}
          {mov.data && filas.length === 0 && <div className="py-8 text-center text-sm font-bold text-ink2">No hay movimientos con este filtro.</div>}
          {mov.data && mov.data.movimientos.length >= 500 && <div className="text-center text-[13px] font-bold text-ink2">Se muestran los 500 más recientes. Acorta el rango para ver menos.</div>}
          <div className="mt-2.5 text-center text-[13px] font-bold text-ink2">Los gastos, deudas y conteos están en sus propias pantallas y en el informe quincenal.</div>
        </>
      )}

      {vista === 'cor' && (
        <>
          <button onClick={abrirAjuste} className="mt-3.5 h-[58px] w-full rounded-[20px] bg-brand text-base font-extrabold text-white">Ajustar el stock de un sabor</button>
          <div className="mt-2 text-center text-[13px] font-bold text-ink2">Solo admin. Todo cambio guarda quién, cuándo, antes, después y por qué. Nunca se borra nada.</div>

          {cor.isPending && enLinea && <div className="mt-3 h-40 animate-pulse rounded-card bg-[#DCD8EC]" />}
          {cor.isError && <div className="mt-3 rounded-[18px] bg-err-bg px-3.5 py-3 text-sm font-extrabold text-err-dark">No se pudo cargar: {(cor.error as Error).message}</div>}
          {au && (
            <>
              <Bloque t="Ventas corregidas o eliminadas" n={au.correcciones_venta.length} vacio="Ninguna en este rango.">
                {[...au.correcciones_venta].reverse().map((c) => <Tarjeta key={c.id}><b className="text-ink">{cuando(c.cuando)} · {nomSede(c.sede)} · {usuario(c.por)}</b><br />{esEliminacion(c) ? <><b className="text-[#8C1D18]">Venta eliminada</b>: era {money(c.antes.total)} ({lineas(c.antes)}){c.antes.deuda_cancelada?.length ? `. Se canceló la deuda de ${c.antes.deuda_cancelada.map((d) => d.nombre).join(', ')}` : ''}</> : <>{money(c.antes.total)} ({lineas(c.antes)}) → {money(c.despues.total)} ({lineas(c.despues)})</>}<br />Motivo: {c.motivo}</Tarjeta>)}
              </Bloque>
              <Bloque t="Gastos editados o anulados" n={au.cambios_gasto.length} vacio={cor.data?.gastos_registro.sin_registro ? 'Sin registro de gastos en estas fechas (anterior a la nueva etapa).' : 'Ninguno en este rango.'}>
                {[...au.cambios_gasto].reverse().map((c) => <Tarjeta key={c.id}><b className="text-ink">{cuando(c.cuando)} · {c.tipo === 'anulacion' ? 'Anulado' : 'Editado'} · {nomSede(c.sede)} · {usuario(c.por)}</b><br />“{c.concepto}”: {c.tipo === 'anulacion' ? money(c.antes.monto) : `${money(c.antes.monto)} → ${money(c.despues?.monto ?? 0)}`}<br />Motivo: {c.motivo}</Tarjeta>)}
              </Bloque>
              <Bloque t="Ajustes de inventario" n={au.ajustes_inventario.length} vacio="Ninguno en este rango.">
                {[...au.ajustes_inventario].reverse().map((a) => { const d = a.despues - a.antes; return (
                  <div key={a.id} className="mt-2 flex items-center gap-3 rounded-[20px] bg-white px-3.5 py-3">
                    <div className="min-w-0 flex-1"><div className="text-sm font-extrabold leading-[1.15]">{lab[a.flavor_id] ?? 'Sabor'} <span className="text-[13px] text-ink2">· {nomSede(a.sede)}</span></div>
                      <div className="text-[13px] font-bold text-ink2">Motivo: {a.motivo}</div><div className="text-[13px] font-bold text-ink2">{usuario(a.por)} · {cuando(a.cuando)}</div></div>
                    <div className="text-right"><div className="font-display text-lg font-semibold">{a.antes} → {a.despues}</div>
                      <div className="mt-0.5 inline-block rounded-full px-2 py-0.5 text-[13px] font-extrabold" style={{ background: d < 0 ? '#FDE0DD' : '#DDF0C2', color: d < 0 ? '#8C1D18' : '#2F5A12' }}>{d > 0 ? '+' : ''}{d}</div></div>
                  </div>) })}
              </Bloque>
              <Bloque t="Conteos" n={au.conteos.length} vacio="Ninguno en este rango.">
                {[...au.conteos].reverse().map((c) => <Tarjeta key={c.id}><b className="text-ink">{fechaCorta(c.fecha)} · {nomSede(c.sede)} · {usuario(c.por)}</b><br />{c.tipo === 'inicial' ? 'Conteo inicial (nueva etapa), sin alertas de diferencia' : `Conteo del viernes: ${c.diferencias} ${c.diferencias === 1 ? 'diferencia' : 'diferencias'}`} · {c.sabores} sabores, {c.contado} helados contados</Tarjeta>)}
              </Bloque>
              <Bloque t="Envíos con diferencia" n={au.envios_diferencia.length} vacio="Ninguno en este rango.">
                {[...au.envios_diferencia].reverse().map((e, n) => <Tarjeta key={n}><b className="text-ink">Envío del {fechaCorta(e.fecha_envio)}{e.por ? ` · ${usuario(e.por)}` : ''}</b><br />{lab[e.flavor_id] ?? 'Sabor'}: enviados {e.enviado}, llegaron {e.recibido ?? '?'} ({e.diferencia > 0 ? '+' : ''}{e.diferencia})<br />Motivo: {e.motivo ?? 'sin motivo'}</Tarjeta>)}
              </Bloque>
              <Bloque t="Acciones del admin sobre envíos" n={au.acciones_envio.length} vacio="Ninguna en este rango.">
                {[...au.acciones_envio].reverse().map((a) => <Tarjeta key={a.id}><b className="text-ink">{cuando(a.cuando)} · {usuario(a.por)}</b><br />{a.tipo === 'devuelto' ? 'Devolvió a Principal' : 'Confirmó por Gacha'} el envío del {fechaCorta(a.fecha_envio)}<br />Motivo: {a.motivo}</Tarjeta>)}
              </Bloque>
            </>
          )}
        </>
      )}

      {sel && (
        <Hoja onClose={() => setSel(null)}>
          <div className="mt-3.5 flex items-center gap-3">
            <div className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-2xl font-display text-[13px] font-semibold" style={{ background: T[sel.tipo].bg, color: T[sel.tipo].fg }}>{T[sel.tipo].short}</div>
            <div className="min-w-0 flex-1"><h2 className="m-0 font-display text-xl font-semibold leading-[1.15]">{titulo(sel)}</h2><div className="text-[13px] font-bold text-ink2">{sel.detalle}</div></div>
            <Cerrar onClose={() => setSel(null)} />
          </div>
          <div className="mt-2.5">
            {([['Cuándo', cuando(sel.cuando)], ['Sede', nomSede(sel.sede)], ['Lo registró', usuario(sel.por)], ['Valor', fmt(sel)]] as const).map(([k, v]) => (
              <div key={k} className="flex justify-between border-b border-[#ECE9F5] py-2.5 text-sm font-bold last:border-b-0"><span className="text-ink2">{k}</span><span>{v}</span></div>
            ))}
          </div>
          {sel.corregido && <div className="mt-2 rounded-2xl bg-[#FFF1D6] px-3.5 py-3 text-[13px] font-extrabold leading-[1.4] text-[#7A4A00]">Este movimiento tiene correcciones. El detalle (antes, después, quién y por qué) está en la pestaña Correcciones.</div>}
          <div className="mt-3 rounded-2xl bg-bg px-3.5 py-3 text-[13px] font-bold leading-[1.4] text-ink2">
            {sel.tipo === 'venta' ? 'Para corregir una venta, ábrela en Ventas > Historial: queda anotado el valor anterior y el motivo.'
              : sel.tipo === 'prod' ? 'Para corregir producción, edita o retira el lote en Producción > Lotes.'
              : sel.tipo === 'envio' ? 'Un envío pendiente se confirma o se devuelve desde Envíos (acciones del admin).'
              : 'Para corregir el stock de un sabor usa “Ajustar el stock” en la pestaña Correcciones.'}
          </div>
          <button onClick={() => setSel(null)} className="mt-3 h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Listo</button>
        </Hoja>
      )}

      {ajOpen && (
        <Hoja onClose={() => setAjOpen(false)}>
          <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">Ajustar stock</h2>
          <div className="mt-2.5 flex gap-1.5 rounded-2xl bg-[#D8DCE8] p-1">
            {(['principal', 'gacha'] as const).map((s) => <button key={s} onClick={() => { setASede(s); setAVal(null) }} className={seg(aSede === s, 'h-11')}>{nomSede(s)}</button>)}
          </div>
          <div className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5">
            {sabores.map((f) => (
              <button key={f.id} onClick={() => { setAF(f.id); setAVal(null) }} className={`flex h-11 flex-none items-center gap-1.5 rounded-full px-3.5 text-[13px] font-extrabold ${fAj === f.id ? 'bg-brand text-white' : 'bg-[#E8E4F6] text-ink'}`}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: f.dark }} />{f.label}
              </button>
            ))}
          </div>
          <div className="mt-3 rounded-[20px] bg-bg p-3.5">
            <div className="text-[13px] font-bold text-ink2">El sistema dice: {sis} en {nomSede(aSede)}</div>
            <div className="mt-1.5 flex items-center justify-between">
              <button aria-label="Menos" onClick={() => setAVal(Math.max(0, val - 1))} className="h-12 w-12 rounded-full bg-white text-2xl font-extrabold text-brand">−</button>
              <span className="font-display text-[34px] font-semibold">{val}</span>
              <button aria-label="Más" onClick={() => setAVal(val + 1)} className="h-12 w-12 rounded-full bg-brand text-2xl font-extrabold text-white">+</button>
            </div>
            <div className="mt-3 text-[13px] font-extrabold text-ink2">Motivo (obligatorio)</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {RAZONES.map((r) => <button key={r} onClick={() => setARazon(r)} className={`h-11 rounded-full px-3.5 text-[13px] font-extrabold ${aRazon === r ? 'bg-brand text-white' : 'bg-white text-brand'}`}>{r}</button>)}
            </div>
            {aRazon === 'Otro' && <input value={aOtro} onChange={(e) => setAOtro(e.target.value)} maxLength={120} placeholder="Escribe el motivo" className="mt-2 box-border h-12 w-full rounded-xl border-2 border-lila bg-white px-3 text-base font-bold text-ink" />}
          </div>
          {errAj && <div className="mt-2 rounded-2xl bg-err-bg px-3.5 py-2.5 text-[13px] font-extrabold text-err-dark">{errAj}</div>}
          {!enLinea && <div className="mt-2 text-[13px] font-extrabold text-warn">Necesitas conexión para ajustar el stock.</div>}
          <div className="mt-3.5 flex gap-2.5">
            <button onClick={() => setAjOpen(false)} className="h-[52px] flex-1 rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Cancelar</button>
            <button onClick={guardarAjuste} disabled={!puede} className="h-[52px] flex-[2] rounded-[18px] bg-brand text-base font-extrabold text-white disabled:bg-[#B8B2D0]">{guardando ? 'Guardando…' : 'Guardar ajuste'}</button>
          </div>
          {!puede && !guardando && <div className="mt-1.5 text-center text-[13px] font-bold text-ink2">{!motivo ? 'Elige el motivo del ajuste.' : val === sis ? 'Cambia la cantidad para ajustar.' : ''}</div>}
        </Hoja>
      )}

      {msg && <div className="fixed bottom-24 left-4 right-4 z-40 mx-auto max-w-[448px] rounded-2xl bg-[#2B2152] px-4 py-3 text-center text-[13px] font-extrabold text-white">{msg}</div>}
    </div>
  )
}
