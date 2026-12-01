import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { agruparPersonas, textoEdad, useDeudasPagadas, useDeudasPendientes, type Persona } from '../lib/deudas'
import { encolar, reintentar, useCola, type ItemPagoDeuda } from '../lib/cola'
import { useSabores } from '../lib/datos'
import { fechaBogota, fechaCorta } from '../lib/fechas'
import { money, uuid } from '../lib/formato'
import { useEnLinea } from '../lib/useEnLinea'
import Estado from '../components/Estado'
import Campana from '../components/Campana'
import { Hoja } from '../components/Hoja'
import { EstadoEnvio } from './ventas/Vender'
import ErrorConsulta from '../components/ErrorConsulta'

const METODOS = [
  { id: 'efectivo', label: 'Efectivo', bg: '#DDF0C2', fg: '#2F5A12' },
  { id: 'nequi', label: 'Nequi', bg: '#E8E4F6', fg: '#4A388E' },
  { id: 'llave', label: 'Llave', bg: '#FFF1D6', fg: '#7A4A00' },
] as const
const NOMBRE_METODO = { efectivo: 'Efectivo', nequi: 'Nequi', llave: 'Llave' }

export default function Deudas() {
  const { perfil } = useAuth()
  const enLinea = useEnLinea()
  const { todos } = useSabores()
  const pend = useDeudasPendientes()
  const pagadas = useDeudasPagadas()
  const { items } = useCola()
  const [sede, setSede] = useState<'A' | 'principal' | 'gacha'>('A')
  const [objetivo, setObjetivo] = useState<Persona | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  // Lo que ya se marcó como pagado en este celular (aunque falte enviarlo) deja de estar por cobrar
  const pagosLocales = items.filter((i): i is ItemPagoDeuda => i.tipo === 'pago_deuda' && i.estado !== 'enviada')
  const idsPagados = new Set(pagosLocales.flatMap((p) => p.deudaIds))
  const personas = agruparPersonas((pend.data ?? []).filter((d) => !idsPagados.has(d.id))).filter((p) => sede === 'A' || p.sede === sede)
  const label = (id: string) => todos.find((s) => s.id === id)?.label ?? 'Sabor'
  const itemHecho = items.find((i): i is ItemPagoDeuda => i.id === hecho && i.tipo === 'pago_deuda') ?? null

  async function pagar(metodo: 'efectivo' | 'nequi' | 'llave') {
    if (!objetivo || !perfil || guardando) return
    setGuardando(true)
    const id = uuid()
    await encolar({
      tipo: 'pago_deuda', id, creado: Date.now(), estado: 'por_enviar', usuarioId: perfil.userId, usuario: perfil.nombre,
      deudaIds: objetivo.deudas.map((d) => d.id), nombre: objetivo.nombre, sede: objetivo.sede, monto: objetivo.monto, metodo,
    })
    setObjetivo(null); setHecho(id); setGuardando(false)
  }

  const chip = (v: typeof sede, t: string) => (
    <button onClick={() => setSede(v)} className={`h-[46px] flex-1 rounded-xl text-sm font-extrabold ${sede === v ? 'bg-brand text-white' : 'bg-transparent text-brand'}`}>{t}</button>
  )
  const total = personas.reduce((a, p) => a + p.monto, 0)

  return (
    <div>
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1"><div className="text-sm font-bold text-ink2">Helados fiados</div><h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Deudas</h1></div>
        <Estado />
        <Campana />
      </div>

      <div className="mt-4 rounded-card bg-[#FFF1A0] p-4">
        <div className="text-sm font-extrabold text-[#7A5A00]">Por cobrar</div>
        <div className="font-display text-[40px] font-semibold leading-[1.15] text-[#5C4300]">{money(total)}</div>
        <div className="text-sm font-bold text-[#7A5A00]">{personas.length} {personas.length === 1 ? 'persona' : 'personas'} · {personas.reduce((a, p) => a + p.unidades, 0)} helados entregados sin pago</div>
      </div>

      <div className="mt-3 flex gap-1.5 rounded-2xl bg-[#D8DCE8] p-1">{chip('A', 'Ambas')}{chip('principal', 'Principal')}{chip('gacha', 'Gacha')}</div>

      <div className="mt-3 rounded-[18px] bg-brand-soft px-3.5 py-3 text-sm font-bold leading-[1.4] text-[#3A2D70]">
        Para anotar un fiado, usa <b>Fiado</b> al cobrar en Ventas. Los helados salen del stock, pero el dinero solo entra cuando marcas "Ya pagó".
      </div>

      {pend.isPending && !pend.data && <div className="mt-3 h-32 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {pend.isError && !pend.data && <ErrorConsulta error={pend.error} que="las deudas" onReintentar={() => void pend.refetch()} className="mt-3" />}

      {personas.map((p) => (
        <div key={p.clave} className="mt-3 rounded-card bg-white p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft font-display text-[22px] font-semibold text-brand">{p.nombre.replace(/^doña\s+|^don\s+/i, '').charAt(0).toUpperCase()}</div>
            <div className="min-w-0 flex-1">
              <div className="font-display text-xl font-semibold leading-[1.1]">{p.nombre}</div>
              <div className="text-[13px] font-bold" style={{ color: p.dias >= 7 ? '#B23A1E' : '#5B5280' }}>{textoEdad(p.dias)} · {p.sede === 'gacha' ? 'Gacha' : 'Principal'}</div>
            </div>
            <div className="font-display text-[22px] font-semibold">{money(p.monto)}</div>
          </div>
          <div className="mt-2">
            {[...p.lineas.entries()].map(([id, l]) => (
              <div key={id} className="flex justify-between gap-2 border-t border-line py-2 text-sm font-bold"><span className="text-ink2">{l.cantidad} {label(id)}</span><span>{money(l.monto)}</span></div>
            ))}
          </div>
          <button onClick={() => setObjetivo(p)} className="mt-2 h-[54px] w-full rounded-[18px] bg-brand text-base font-extrabold text-white">Ya pagó</button>
        </div>
      ))}

      {pend.data && personas.length === 0 && (
        <div className="mt-3 rounded-card bg-white px-[18px] py-7 text-center text-base font-bold leading-normal text-ink2">No hay deudas pendientes. Todo está al día.</div>
      )}

      {(pagosLocales.length > 0 || (pagadas.data ?? []).length > 0) && (
        <>
          <h2 className="mb-0 mt-[22px] font-display text-xl font-semibold">Pagadas recientemente</h2>
          <div className="mt-2.5 rounded-card bg-white px-3.5 py-1">
            {pagosLocales.map((x) => (
              <div key={x.id} className="flex items-center justify-between border-t border-line py-3 first:border-t-0">
                <div><div className="text-[15px] font-extrabold">{x.nombre}</div><div className="text-[13px] font-bold text-ink2">Pagó con {NOMBRE_METODO[x.metodo]} · hoy · <span className={x.estado === 'error' ? 'text-err-dark' : 'text-warn'}>{x.estado === 'error' ? 'No se pudo enviar' : 'Por enviar'}</span></div>
                  {x.estado === 'error' && <button onClick={() => reintentar(x.id)} className="mt-1 h-11 rounded-full bg-brand px-4 text-[13px] font-extrabold text-white">Reintentar</button>}</div>
                <div className="text-[15px] font-extrabold text-[#2F5A12]">{money(x.monto)}</div>
              </div>
            ))}
            {agruparPagadas(pagadas.data ?? []).map((x) => (
              <div key={x.clave} className="flex items-center justify-between border-t border-line py-3 first:border-t-0">
                <div><div className="text-[15px] font-extrabold">{x.nombre}</div><div className="text-[13px] font-bold text-ink2">Pagó con {x.metodo} · {x.fecha}</div></div>
                <div className="text-[15px] font-extrabold text-[#2F5A12]">{money(x.monto)}</div>
              </div>
            ))}
          </div>
        </>
      )}

      {objetivo && (
        <Hoja onClose={() => setObjetivo(null)}>
          <h2 className="mb-0 mt-4 font-display text-2xl font-semibold">¿Cómo pagó {objetivo.nombre}?</h2>
          <div className="mt-1 text-[15px] font-bold text-ink2">{money(objetivo.monto)} se sumarán a las ventas de hoy.</div>
          <div className="mt-4 flex flex-col gap-2.5">
            {METODOS.map((m) => (
              <button key={m.id} onClick={() => pagar(m.id)} disabled={guardando} className="h-[60px] rounded-[18px] text-lg font-extrabold" style={{ background: m.bg, color: m.fg }}>{m.label}</button>
            ))}
          </div>
          <button onClick={() => setObjetivo(null)} className="mt-2 h-[50px] w-full text-[15px] font-extrabold text-ink2">Cancelar</button>
        </Hoja>
      )}

      {itemHecho && (
        <Hoja onClose={() => setHecho(null)}>
          <div className="pt-4 text-center">
            <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
            </div>
            <h2 className="mb-0 mt-3.5 font-display text-2xl font-semibold">¡Deuda pagada!</h2>
            <div className="mt-1.5 text-[15px] font-bold text-ink2">{itemHecho.nombre} pagó {money(itemHecho.monto)} con {NOMBRE_METODO[itemHecho.metodo]}. Ya cuenta en las ventas de hoy y en el cierre de quincena.</div>
            <EstadoEnvio estado={itemHecho.estado} error={itemHecho.error} enLinea={enLinea} onReintentar={() => reintentar(itemHecho.id)} />
            <button onClick={() => setHecho(null)} className="mt-5 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Listo</button>
          </div>
        </Hoja>
      )}
    </div>
  )
}

/** Las deudas pagadas juntas (misma persona, mismo momento y método) se muestran como un solo pago */
function agruparPagadas(filas: { id: string; nombre: string; monto: number; sede: string; pagada_en: string | null; pagada_metodo: 'efectivo' | 'nequi' | 'llave' | null }[]) {
  const m = new Map<string, { clave: string; nombre: string; monto: number; metodo: string; fecha: string }>()
  for (const d of filas) {
    if (!d.pagada_en || !d.pagada_metodo) continue
    const clave = `${d.sede}|${d.nombre.toLowerCase().trim()}|${d.pagada_en.slice(0, 16)}|${d.pagada_metodo}`
    const x = m.get(clave)
    if (x) x.monto += d.monto
    else m.set(clave, { clave, nombre: d.nombre.trim(), monto: d.monto, metodo: NOMBRE_METODO[d.pagada_metodo], fecha: fechaCorta(fechaBogota(new Date(d.pagada_en).getTime())) })
  }
  return [...m.values()].slice(0, 10)
}
