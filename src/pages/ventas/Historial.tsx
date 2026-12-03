import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../auth/AuthContext'
import { supabase } from '../../lib/supabase'
import { useSabores, usePrecios } from '../../lib/datos'
import { encolar, reintentar, useCola, type LineaVenta, type Pagos } from '../../lib/cola'
import { fechaBogota, horaBogota, hoyBogota, sumarDias, tituloDia } from '../../lib/fechas'
import { money, uuid } from '../../lib/formato'
import type { Sede } from '../../lib/permisos'
import { useEnLinea } from '../../lib/useEnLinea'
import { Cerrar, Hoja } from '../../components/Hoja'
import { descuentoEnPesos, puedeAjustar, textoDescuento, type AjustesEnvio } from '../../lib/ajustes'
import PagoSelector, { pagoDesde, pagosDe, textoPago, type Pago } from '../../components/PagoSelector'
import { EstadoEnvio } from './Vender'
import ErrorConsulta from '../../components/ErrorConsulta'

interface FilaOrden {
  id: string; date: string; sede: string; total: number; payment_type: string; amount_cash: number; amount_nequi: number; amount_llave: number
  created_by: string | null; created_at: string
  subtotal: number | null; descuento: number | null; descuento_pct: number | null; descuento_motivo: string | null; descuento_por: string | null
  sales_log: { flavor_id: string; quantity: number; unit_price: number; precio_lista: number | null; excepcion_motivo: string | null; excepcion_por: string | null }[]
  ventas_cliente: { client_id: string } | { client_id: string }[] | null
  venta_correcciones: { id: string; motivo: string; cuando: string; por: string | null; antes: SnapVenta | null; despues: { anulada?: boolean } | null }[]
  deudas: { nombre: string; estado: 'pendiente' | 'pagada'; pagada_metodo: string | null }[]
}

/** Cómo era la venta antes de corregirla o eliminarla (venta_correcciones.antes) */
interface SnapVenta { total: number; lineas: { flavor_id: string; quantity: number; unit_price: number; precio_lista?: number | null; excepcion_motivo?: string | null; excepcion_por?: string | null }[]; descuento?: number | null; descuento_pct?: number | null; descuento_motivo?: string | null; descuento_por?: string | null; deuda_cancelada?: { nombre: string; monto: number }[] }

export interface VentaVista {
  /** Venta eliminada (anulada con registro): ya no cuenta, pero queda en el historial con su motivo */
  anulada?: boolean
  /** Lo que valía antes de eliminarla */
  totalAntes?: number
  key: string // lo que se manda a corregir_venta: UUID del celular si lo tiene, si no el id de la orden
  ts: number
  fecha: string
  lineas: LineaVenta[]
  pagos: Pagos
  total: number
  /** Suma de las líneas antes del descuento (solo si hubo descuento) */
  subtotal?: number
  /** Descuento sobre el total: valor en pesos, % si se puso así, por qué y quién */
  descuento?: { valor: number; pct: number | null; motivo: string; por: string }
  autorId: string | null
  autor: string
  corregida: boolean
  /** Venta fiada: el dinero no cuenta hasta que paguen. `pagada` = ya marcaron "Ya pagó" */
  fiado?: { nombre: string; pagada: boolean; metodo?: string | null }
  motivo?: string
  local?: 'por_enviar' | 'error'
  localId?: string
  error?: string
}

const DIAS = 7
interface PagoFila { id: string; nombre: string; monto: number; ts: number; metodo: 'efectivo' | 'nequi' | 'llave'; local?: 'por_enviar' | 'error' }
const un = <T,>(x: T | T[] | null | undefined): T | undefined => (Array.isArray(x) ? x[0] : x ?? undefined)

export default function Historial({ sede, aviso }: { sede: Sede; aviso: (t: string) => void }) {
  const { perfil } = useAuth()
  const enLinea = useEnLinea()
  const { sabores, todos } = useSabores()
  const precios = usePrecios(sede)
  const { items } = useCola()
  const hoy = hoyBogota()
  const desde = sumarDias(hoy, -(DIAS - 1))

  const ordenes = useQuery({
    queryKey: ['ventas-hist', sede, desde],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sales_orders')
        .select('id, date, sede, total, payment_type, amount_cash, amount_nequi, amount_llave, created_by, created_at, subtotal, descuento, descuento_pct, descuento_motivo, descuento_por, sales_log(flavor_id, quantity, unit_price, precio_lista, excepcion_motivo, excepcion_por), ventas_cliente(client_id), venta_correcciones(id, motivo, cuando, por, antes, despues), deudas(nombre, estado, pagada_metodo)')
        .eq('sede', sede).gte('date', desde).order('created_at', { ascending: false }).limit(400)
      if (error) throw new Error(error.message)
      return (data ?? []) as unknown as FilaOrden[]
    },
    refetchInterval: 60_000,
  })
  const nombres = useQuery({
    queryKey: ['perfiles'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('user_id, full_name, username')
      if (error) throw new Error(error.message)
      return Object.fromEntries((data ?? []).map((p) => [p.user_id, p.full_name || p.username]))
    },
  })

  // `todos` incluye sabores inactivos (Mora mini): sus ventas históricas siguen mostrándose con su nombre
  const etiqueta = (id: string) => todos.find((s) => s.id === id)?.label ?? 'Sabor'

  const ventas = useMemo<VentaVista[]>(() => {
    const out: VentaVista[] = []
    const idsServidor = new Set<string>()
    for (const o of ordenes.data ?? []) {
      const cid = un(o.ventas_cliente)?.client_id
      if (cid) idsServidor.add(cid)
      const ult = [...(o.venta_correcciones ?? [])].sort((a, b) => b.cuando.localeCompare(a.cuando))[0]
      const anulada = !!ult && (ult.despues?.anulada === true || (Number(o.total) === 0 && (o.sales_log ?? []).length === 0))
      // Una venta eliminada ya no tiene líneas: se muestra lo que era según el registro (la primera corrección guarda "cómo era")
      const original = anulada ? [...(o.venta_correcciones ?? [])].sort((a, b) => a.cuando.localeCompare(b.cuando))[0]?.antes ?? null : null
      out.push({
        key: cid ?? o.id, ts: new Date(o.created_at).getTime(), fecha: o.date,
        ...(anulada ? { anulada: true, totalAntes: Number(original?.total ?? 0) } : {}),
        lineas: (anulada ? original?.lineas ?? [] : o.sales_log ?? []).map((l) => ({
          flavor_id: l.flavor_id, label: etiqueta(l.flavor_id), quantity: Number(l.quantity), unit_price: Number(l.unit_price),
          ...(l.excepcion_motivo ? { lista: Number(l.precio_lista ?? l.unit_price), excepcion: l.excepcion_motivo, excepcionPor: (l.excepcion_por && nombres.data?.[l.excepcion_por]) || '—' } : {}),
        })),
        ...(!anulada && Number(o.descuento ?? 0) > 0 ? { subtotal: Number(o.subtotal ?? Number(o.total) + Number(o.descuento)), descuento: { valor: Number(o.descuento), pct: o.descuento_pct == null ? null : Number(o.descuento_pct), motivo: o.descuento_motivo ?? '', por: (o.descuento_por && nombres.data?.[o.descuento_por]) || '—' } } : {}),
        pagos: { efectivo: Number(o.amount_cash), nequi: Number(o.amount_nequi), llave: Number(o.amount_llave) },
        total: Number(o.total), autorId: o.created_by, autor: (o.created_by && nombres.data?.[o.created_by]) || '—',
        corregida: !!ult, motivo: ult?.motivo,
        ...(o.payment_type === 'fiado' ? { fiado: { nombre: o.deudas?.[0]?.nombre ?? 'Fiado', pagada: o.deudas?.some((d) => d.estado === 'pagada') ?? false, metodo: o.deudas?.[0]?.pagada_metodo } } : {}),
      })
    }
    // Ventas hechas en este celular que el servidor aún no tiene
    for (const i of items) {
      if (i.tipo !== 'venta' || i.sede !== sede || i.estado === 'enviada' || idsServidor.has(i.id)) continue
      out.push({
        key: i.id, ts: i.creado, fecha: fechaBogota(i.creado), lineas: i.lineas, pagos: i.pagos, total: i.total,
        ...((i.descuento ?? 0) > 0 && i.ajustes && 'motivo' in i.ajustes ? { subtotal: i.subtotal ?? i.total + (i.descuento ?? 0), descuento: { valor: i.descuento ?? 0, pct: i.ajustes.pct, motivo: i.ajustes.motivo, por: i.usuario } } : {}),
        autorId: i.usuarioId, autor: i.usuario, corregida: false, ...(i.fiado ? { fiado: { nombre: i.fiado, pagada: false } } : {}), local: i.estado, localId: i.id, error: i.error,
      })
    }
    // Correcciones pendientes de enviar se ven ya aplicadas
    const pend = items.filter((i) => i.tipo === 'correccion' && i.estado !== 'enviada').sort((a, b) => a.creado - b.creado)
    for (const c of pend) {
      if (c.tipo !== 'correccion') continue
      const v = out.find((x) => x.key === c.ventaId || x.localId === c.ventaId)
      if (v) {
        Object.assign(v, { lineas: c.lineas, pagos: c.pagos, total: c.total, corregida: true, motivo: c.motivo, local: v.local ?? c.estado, localId: v.localId ?? c.id, error: v.error ?? c.error })
        // El descuento se conserva (o se quita) tal como lo calculó la corrección
        if ((c.descuento ?? 0) > 0 && v.descuento) { v.subtotal = c.subtotal ?? c.total + (c.descuento ?? 0); v.descuento = { ...v.descuento, valor: c.descuento ?? 0 } } else { delete v.descuento; delete v.subtotal }
      }
    }
    // Eliminaciones pendientes de enviar: la venta ya se ve eliminada
    const elim = items.filter((i) => i.tipo === 'anulacion' && i.estado !== 'enviada').sort((a, b) => a.creado - b.creado)
    for (const c of elim) {
      if (c.tipo !== 'anulacion') continue
      const v = out.find((x) => x.key === c.ventaId || x.localId === c.ventaId)
      if (v && !v.anulada) Object.assign(v, { anulada: true, totalAntes: v.total, total: 0, corregida: true, motivo: c.motivo, local: v.local ?? c.estado, localId: v.localId ?? c.id, error: v.error ?? c.error })
    }
    return out.sort((a, b) => b.ts - a.ts)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordenes.data, nombres.data, items, sede, todos])

  // Deudas fiadas que se pagaron: el dinero cuenta el día en que se marca "Ya pagó", no el día de la venta
  const deudasPagadas = useQuery({
    queryKey: ['deudas', 'pagadas-hist', sede, desde],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('deudas').select('id, nombre, monto, pagada_en, pagada_metodo').eq('sede', sede).eq('estado', 'pagada').gte('pagada_en', `${desde}T00:00:00-05:00`).order('pagada_en', { ascending: false }).limit(200)
      if (error) throw new Error(error.message)
      return (data ?? []) as { id: string; nombre: string; monto: number; pagada_en: string; pagada_metodo: 'efectivo' | 'nequi' | 'llave' }[]
    },
  })
  const pagos = useMemo<PagoFila[]>(() => {
    const locales: PagoFila[] = items.flatMap((i) => (i.tipo === 'pago_deuda' && i.sede === sede && i.estado !== 'enviada'
      ? [{ id: i.id, nombre: i.nombre, monto: i.monto, ts: i.creado, metodo: i.metodo, local: i.estado }] : []))
    const servidor: PagoFila[] = (deudasPagadas.data ?? []).map((d) => ({ id: d.id, nombre: d.nombre, monto: d.monto, ts: new Date(d.pagada_en).getTime(), metodo: d.pagada_metodo }))
    return [...locales, ...servidor].sort((a, b) => b.ts - a.ts)
  }, [items, deudasPagadas.data, sede])

  const dias = useMemo(() => {
    const m = new Map<string, [VentaVista[], PagoFila[]]>()
    for (const v of ventas) m.set(v.fecha, [[...(m.get(v.fecha)?.[0] ?? []), v], m.get(v.fecha)?.[1] ?? []])
    for (const p of pagos) { const f = fechaBogota(p.ts); m.set(f, [m.get(f)?.[0] ?? [], [...(m.get(f)?.[1] ?? []), p]]) }
    return [...m.entries()].map(([f, [v, p]]) => [f, v, p] as [string, VentaVista[], PagoFila[]]).sort((a, b) => b[0].localeCompare(a[0]))
  }, [ventas, pagos])

  const [sel, setSel] = useState<string | null>(null)
  const venta = ventas.find((v) => v.key === sel) ?? null
  const vigentes = ventas.filter((v) => !v.anulada)
  const totalGeneral = vigentes.filter((v) => !v.fiado).reduce((a, v) => a + v.total, 0) + pagos.reduce((a, p) => a + p.monto, 0)
  const nombreSede = sede === 'gacha' ? 'Gacha' : 'Principal'

  return (
    <div>
      <div className="mt-3.5 rounded-card bg-brand px-4 py-3.5 text-white">
        <div className="text-[13px] font-bold text-[#DAD4F0]">Ventas de {nombreSede} · últimos {DIAS} días</div>
        <div className="font-display text-[34px] font-semibold leading-[1.15]">{money(totalGeneral)}</div>
        <div className="text-[13px] font-bold text-[#DAD4F0]">{vigentes.length} ventas{ventas.length > vigentes.length ? ` (${ventas.length - vigentes.length} eliminadas)` : ''}{pagos.length > 0 ? ` · ${pagos.length} ${pagos.length === 1 ? 'pago de deuda' : 'pagos de deuda'}` : ''} · toca una venta para verla, corregirla o eliminarla</div>
      </div>

      {ordenes.isError && !ordenes.data && (
        <ErrorConsulta error={ordenes.error} que="el historial de ventas" onReintentar={() => void ordenes.refetch()} className="mt-3" />
      )}
      {ordenes.isPending && !ordenes.data && <div className="mt-3 h-40 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {ordenes.data && ventas.length === 0 && (
        <div className="mt-3.5 rounded-card bg-white px-5 py-8 text-center">
          <div className="font-display text-[22px] font-semibold">Aún no hay ventas</div>
          <div className="mt-1 text-[15px] font-bold text-ink2">Cuando registres la primera, aparecerá aquí.</div>
        </div>
      )}

      {dias.map(([fecha, lista, pagosDia]) => (
        <div key={fecha}>
          <h2 className="mb-0 mt-[18px] font-display text-[19px] font-semibold">{tituloDia(fecha, hoy)}</h2>
          <div className="mt-2 rounded-card bg-white px-3.5 py-0.5">
            {lista.map((v) => (
              <button key={v.key} onClick={() => setSel(v.key)} className="flex min-h-[64px] w-full items-center gap-2.5 border-0 border-t border-line bg-transparent py-2 text-left first:border-t-0">
                <div className="w-14 text-[13px] font-extrabold text-ink2">{horaBogota(v.ts)}</div>
                <div className="min-w-0 flex-1">
                  <div className={`text-sm font-extrabold leading-[1.2] ${v.anulada ? 'text-ink2 line-through' : ''}`}>{v.lineas.map((l) => `${l.quantity} ${l.label}`).join(' · ') || 'Venta'}</div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {v.anulada
                      ? <span className="rounded-full bg-err-bg px-2.5 py-0.5 text-[13px] font-extrabold text-err-dark">Eliminada</span>
                      : <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[13px] font-extrabold text-brand">{v.fiado ? (v.fiado.pagada ? 'Fiado · pagado' : 'Fiado') : textoPago(v.pagos).replace(/ \$[\d.]+/g, '')}</span>}
                    {v.corregida && !v.anulada && <span className="rounded-full bg-warn-bg px-2.5 py-0.5 text-[13px] font-extrabold text-warn">Corregida</span>}
                    {!v.anulada && v.descuento && <span className="rounded-full bg-[#FFE3C2] px-2.5 py-0.5 text-[13px] font-extrabold text-[#8A4B00]">Descuento − {money(v.descuento.valor)}</span>}
                    {!v.anulada && v.lineas.some((l) => l.excepcion) && <span className="rounded-full bg-[#FFE3C2] px-2.5 py-0.5 text-[13px] font-extrabold text-[#8A4B00]">Precio especial</span>}
                    {v.local === 'por_enviar' && <span className="rounded-full bg-warn-bg px-2.5 py-0.5 text-[13px] font-extrabold text-warn">Por enviar</span>}
                    {v.local === 'error' && <span className="rounded-full bg-err-bg px-2.5 py-0.5 text-[13px] font-extrabold text-err-dark">No se pudo enviar</span>}
                  </div>
                </div>
                <div className={`font-display text-lg font-semibold ${v.anulada ? 'text-ink2 line-through' : ''}`}>{money(v.anulada ? v.totalAntes ?? 0 : v.total)}</div>
              </button>
            ))}
            {pagosDia.map((p) => (
              <div key={p.id} className="flex min-h-[56px] items-center gap-2.5 border-t border-line py-2 first:border-t-0">
                <div className="w-14 text-[13px] font-extrabold text-ink2">{horaBogota(p.ts)}</div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-extrabold leading-[1.2]">Pago de deuda · {p.nombre}</div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-[#FFF1A0] px-2.5 py-0.5 text-[13px] font-extrabold text-[#7A5A00]">Pagó con {p.metodo === 'efectivo' ? 'efectivo' : p.metodo === 'nequi' ? 'Nequi' : 'Llave'}</span>
                    {p.local === 'por_enviar' && <span className="rounded-full bg-warn-bg px-2.5 py-0.5 text-[13px] font-extrabold text-warn">Por enviar</span>}
                    {p.local === 'error' && <span className="rounded-full bg-err-bg px-2.5 py-0.5 text-[13px] font-extrabold text-err-dark">No se pudo enviar</span>}
                  </div>
                </div>
                <div className="font-display text-lg font-semibold">{money(p.monto)}</div>
              </div>
            ))}
          </div>
        </div>
      ))}

      <div className="mt-3 text-center text-[13px] font-bold text-ink2">Cada corrección guarda quién, cuándo y por qué, y aparece en el Historial del admin.</div>

      {venta && perfil && (
        <Detalle
          key={venta.key} venta={venta} sede={sede} sabores={sabores} precioBase={(s) => precios.precioDe(s)}
                    enLinea={enLinea} onClose={() => setSel(null)}
          onGuardar={async (lineas, pago, motivo, subtotal, descuento, ajustes) => {
            const total = subtotal - descuento
            await encolar({
              tipo: 'correccion', id: uuid(), creado: Date.now(), estado: 'por_enviar', sede, ventaId: venta.key,
              lineas, pagos: venta.fiado ? { efectivo: 0, nequi: 0, llave: 0 } : pagosDe(pago, total), total, subtotal, descuento, ...(ajustes ? { ajustes } : {}), motivo, usuarioId: perfil.userId, usuario: perfil.nombre,
            })
            setSel(null)
            aviso('Corrección guardada')
          }}
          onEliminar={async (motivo) => {
            await encolar({
              tipo: 'anulacion', id: uuid(), creado: Date.now(), estado: 'por_enviar', sede, ventaId: venta.key,
              lineas: venta.lineas, total: venta.total, motivo, usuarioId: perfil.userId, usuario: perfil.nombre,
            })
            setSel(null)
            aviso('Venta eliminada. Queda anotada en el historial.')
          }}
        />
      )}
    </div>
  )
}

const MOTIVOS_ELIMINAR = ['Se registró por error', 'Se registró dos veces', 'El cliente no la llevó', 'Otro']

function Detalle({ venta, sede, sabores, precioBase, enLinea, onClose, onGuardar, onEliminar }: {
  venta: VentaVista; sede: Sede; sabores: ReturnType<typeof useSabores>['sabores']; precioBase: (s: ReturnType<typeof useSabores>['sabores'][number]) => number
  enLinea: boolean; onClose: () => void; onGuardar: (l: LineaVenta[], p: Pago, motivo: string, subtotal: number, descuento: number, ajustes?: AjustesEnvio) => Promise<void>; onEliminar: (motivo: string) => Promise<void>
}) {
  const { perfil } = useAuth()
  const [quitarDesc, setQuitarDesc] = useState(false)
  const [editando, setEditando] = useState(false)
  const [eliminando, setEliminando] = useState(false)
  const [razon, setRazon] = useState<string | null>(null)
  const [otro, setOtro] = useState('')
  const motivoEliminar = razon === 'Otro' ? otro.trim() : razon ?? ''
  const [lns, setLns] = useState<LineaVenta[]>(venta.lineas)
  const [pago, setPago] = useState<Pago>(() => pagoDesde(venta.pagos, venta.total))
  const [motivo, setMotivo] = useState('')
  const [guardando, setGuardando] = useState(false)
  const bloqueo = useRef(false)

  const subtotal = lns.reduce((a, l) => a + l.quantity * l.unit_price, 0)
  // El descuento se conserva: el % se recalcula sobre el nuevo subtotal y los pesos se quedan igual (el servidor aplica la misma regla)
  const desc = venta.descuento && !quitarDesc ? descuentoEnPesos(subtotal, { tipo: venta.descuento.pct ? 'pct' : 'pesos', valor: venta.descuento.pct ?? venta.descuento.valor }) : 0
  const descExcede = !!venta.descuento && !quitarDesc && !venta.descuento.pct && venta.descuento.valor > subtotal
  const total = subtotal - desc
  const valido = motivo.trim() !== '' && (total > 0 || (!!venta.descuento && subtotal > 0) || lns.some((l) => l.excepcion)) && !descExcede && !guardando
  const puedeQuitar = !!venta.descuento && puedeAjustar(perfil?.rol, sede)
  const cambiar = (i: number, d: number) => setLns((ls) => ls.map((l, k) => (k === i ? { ...l, quantity: Math.max(0, l.quantity + d) } : l)))
  const libres = sabores.filter((s) => !lns.some((l) => l.flavor_id === s.id))

  const unidades = venta.lineas.reduce((a, l) => a + l.quantity, 0)
  if (eliminando) {
    return (
      <Hoja onClose={onClose}>
        <div className="mt-3.5 flex items-center justify-between"><h2 className="m-0 font-display text-[22px] font-semibold">Eliminar venta</h2><Cerrar onClose={onClose} /></div>
        <div className="mt-1.5 text-sm font-bold leading-[1.4] text-ink2">
          Venta de las {horaBogota(venta.ts)} · {money(venta.total)} · {venta.lineas.map((l) => `${l.quantity} ${l.label}`).join(', ')}
        </div>
        <div className="mt-2.5 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold leading-[1.4] text-warn">
          Los {unidades} helados vuelven al stock de {sede === 'gacha' ? 'Gacha' : 'Principal'} y {venta.fiado ? `se cancela la deuda de ${venta.fiado.nombre}` : `los ${money(venta.total)} dejan de contar`}. La venta queda anotada en el historial con tu nombre y el motivo.
        </div>
        <div className="mt-3 text-[13px] font-extrabold text-ink2">¿Por qué la eliminas? (obligatorio)</div>
        <div className="mt-2 flex flex-wrap gap-2">
          {MOTIVOS_ELIMINAR.map((m) => (
            <button key={m} onClick={() => setRazon(m)} className={`h-11 rounded-full px-3.5 text-[13px] font-extrabold ${razon === m ? 'bg-brand text-white' : 'bg-bg text-brand'}`}>{m}</button>
          ))}
        </div>
        {razon === 'Otro' && <input value={otro} onChange={(e) => setOtro(e.target.value)} maxLength={120} placeholder="Escribe el motivo" className="mt-2 box-border h-12 w-full rounded-[14px] border-2 border-lila px-3 text-[15px] font-bold outline-none" />}
        <button
          disabled={!motivoEliminar || guardando}
          onClick={async () => { if (bloqueo.current) return; bloqueo.current = true; setGuardando(true); await onEliminar(motivoEliminar) }}
          className={`mt-3.5 block h-14 w-full rounded-[20px] text-[17px] font-extrabold text-white ${motivoEliminar && !guardando ? 'bg-[#C0392B]' : 'bg-[#B8B2D0]'}`}
        >Eliminar venta</button>
        <button onClick={() => setEliminando(false)} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Cancelar</button>
      </Hoja>
    )
  }

  if (!editando) {
    return (
      <Hoja onClose={onClose}>
        <div className="mt-3.5 flex items-center justify-between">
          <h2 className="m-0 font-display text-[22px] font-semibold">Venta de las {horaBogota(venta.ts)}</h2>
          <div className={`font-display text-[26px] font-semibold ${venta.anulada ? 'text-ink2 line-through' : 'text-brand'}`}>{money(venta.anulada ? venta.totalAntes ?? 0 : venta.total)}</div>
        </div>
        <div className="mt-0.5 text-[13px] font-bold text-ink2">{tituloDia(venta.fecha, hoyBogota())} · {sede === 'gacha' ? 'Gacha' : 'Principal'} · {venta.autor}</div>
        <div className="mt-2.5">
          {venta.lineas.map((l) => (
            <div key={l.flavor_id} className="border-t border-line py-2 text-[15px] font-bold">
              <div className="flex justify-between"><span>{l.quantity} × {l.label}</span><span>{l.excepcion && l.lista != null && <span className="mr-1.5 text-ink2 line-through">{money(l.quantity * l.lista)}</span>}{money(l.quantity * l.unit_price)}</span></div>
              {l.excepcion && <div className="mt-0.5 text-[13px] font-extrabold text-[#8A4B00]">Precio especial: {money(l.unit_price)} c/u (lista {money(l.lista ?? l.unit_price)}) · {l.excepcion} · lo aplicó {l.excepcionPor ?? '—'}</div>}
            </div>
          ))}
        </div>
        {venta.descuento && !venta.anulada && (
          <div className="mt-1 rounded-[14px] bg-[#FFE3C2] px-3 py-2.5 text-[13px] font-extrabold leading-[1.4] text-[#8A4B00]">
            Subtotal {money(venta.subtotal ?? venta.total + venta.descuento.valor)} · Descuento {textoDescuento(venta.descuento.valor, venta.descuento.pct, money)} = {money(venta.total)}<br />
            Motivo: {venta.descuento.motivo || '—'} · lo aplicó {venta.descuento.por}
          </div>
        )}
        <div className="mt-2 text-sm font-extrabold">Pago: {venta.fiado ? `Fiado a ${venta.fiado.nombre} ${venta.fiado.pagada ? '(ya pagó)' : '(sin pagar)'}` : textoPago(venta.pagos)}</div>
        {venta.anulada && <div className="mt-2.5 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold leading-[1.35] text-err-dark">Venta eliminada: ya no cuenta en el dinero ni en el stock. Motivo: {venta.motivo}</div>}
        {venta.corregida && !venta.anulada && <div className="mt-2.5 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-bold leading-[1.35] text-warn">Corregida. Motivo: {venta.motivo}</div>}
        {venta.local && <EstadoEnvio estado={venta.local} error={venta.error} enLinea={enLinea} onReintentar={() => reintentar(venta.localId)} />}
        {venta.anulada ? null : venta.fiado?.pagada ? (
          <div className="mt-3 rounded-[14px] bg-bg px-3 py-2.5 text-[13px] font-bold text-ink2">Esta deuda ya está pagada: la venta no se puede corregir ni eliminar.</div>
        ) : (
          <>
            <button onClick={() => setEditando(true)} className="mt-4 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Corregir esta venta</button>
            <button onClick={() => { setRazon(null); setOtro(''); setEliminando(true) }} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-[#C0392B] bg-white text-base font-extrabold text-[#C0392B]">Eliminar esta venta</button>
          </>
        )}
        <button onClick={onClose} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Cerrar</button>
      </Hoja>
    )
  }

  return (
    <Hoja onClose={onClose}>
      <div className="mt-3.5 flex items-center justify-between"><h2 className="m-0 font-display text-[22px] font-semibold">Corregir venta</h2><Cerrar onClose={onClose} /></div>
      <div className="mt-0.5 text-[13px] font-bold text-ink2">Cambia las cantidades o cómo pagó. Pon 0 si ese sabor no se vendió.</div>
      <div className="mt-2">
        {lns.map((l, i) => (
          <div key={l.flavor_id} className="flex items-center justify-between border-t border-line py-1.5">
            <span className="text-[15px] font-extrabold">{l.label}</span>
            <div className="flex items-center gap-2.5">
              <button aria-label="Menos" onClick={() => cambiar(i, -1)} className="h-11 w-11 rounded-full bg-bg text-[22px] font-extrabold text-brand">−</button>
              <span className="min-w-[26px] text-center font-display text-[22px] font-semibold">{l.quantity}</span>
              <button aria-label="Más" onClick={() => cambiar(i, 1)} className="h-11 w-11 rounded-full bg-bg text-[22px] font-extrabold text-brand">+</button>
            </div>
          </div>
        ))}
      </div>
      {libres.length > 0 && (
        <select
          value="" aria-label="Agregar otro sabor"
          onChange={(e) => {
            const s = sabores.find((x) => x.id === e.target.value)
            if (s && Number.isFinite(precioBase(s))) setLns((ls) => [...ls, { flavor_id: s.id, label: s.label, quantity: 1, unit_price: precioBase(s) }])
          }}
          className="mt-2 h-12 w-full rounded-[14px] border-2 border-lila bg-white px-3 text-[15px] font-bold text-brand"
        >
          <option value="">+ Agregar otro sabor…</option>
          {libres.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      )}
      {venta.descuento && (
        <div className="mt-3 rounded-[14px] bg-[#FFE3C2] px-3 py-2.5 text-[13px] font-extrabold leading-[1.4] text-[#8A4B00]">
          {quitarDesc ? 'Se quitará el descuento.' : `Esta venta tiene descuento (${venta.descuento.pct ? `${venta.descuento.pct} %` : money(venta.descuento.valor)}): ${venta.descuento.pct ? 'se recalcula sobre el nuevo subtotal' : 'se conserva el mismo valor'}. Motivo original: ${venta.descuento.motivo || '—'}.`}
          {descExcede && <div className="mt-1 text-err-dark">El descuento ({money(venta.descuento.valor)}) es mayor que el nuevo subtotal ({money(subtotal)}): sube las cantidades o quítalo.</div>}
          {puedeQuitar && <button type="button" onClick={() => setQuitarDesc((q) => !q)} className="mt-2 block h-11 w-full rounded-[14px] border-2 border-[#8A4B00] bg-white text-[13px] font-extrabold text-[#8A4B00]">{quitarDesc ? 'Conservar el descuento' : 'Quitar el descuento'}</button>}
        </div>
      )}
      {venta.fiado ? (
        <div className="mt-3 rounded-[14px] bg-[#FFF1A0] px-3 py-2.5 text-[13px] font-extrabold text-[#5C4300]">Venta fiada a {venta.fiado.nombre}: sigue sin pago hasta que marquen "Ya pagó" en Deudas.</div>
      ) : (
        <div className="mt-3"><PagoSelector total={total} valor={pago} onChange={setPago} compacto /></div>
      )}
      <div className="mt-3 text-[13px] font-extrabold text-ink2">¿Por qué la corriges? (obligatorio)</div>
      <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: marqué Nequi y fue efectivo" className="mt-1.5 box-border h-12 w-full rounded-[14px] border-2 border-lila px-3 text-[15px] font-bold outline-none" />
      <div className="mt-3 flex items-baseline justify-between"><span className="text-sm font-extrabold text-ink2">Nuevo total{desc > 0 ? ` (con descuento − ${money(desc)})` : ''}</span><span className="font-display text-[26px] font-semibold text-brand">{money(total)}</span></div>
      <button
        disabled={!valido}
        onClick={async () => { if (bloqueo.current) return; bloqueo.current = true; setGuardando(true); await onGuardar(lns.filter((l) => l.quantity > 0), pago, motivo.trim(), subtotal, desc, quitarDesc && venta.descuento ? { quitar: true } : undefined) }}
        className={`mt-3 block h-14 w-full rounded-[20px] text-[17px] font-extrabold text-white ${valido ? 'bg-brand' : 'bg-[#B8B2D0]'}`}
      >Guardar corrección</button>
      <button onClick={() => setEditando(false)} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Cancelar</button>
    </Hoja>
  )
}

