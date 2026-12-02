import { useMemo, useSyncExternalStore } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from './supabase'
import { ErrorBD, type ErrorPostgrest } from './errores'
import { useAuth } from '../auth/AuthContext'
import { sedesDe, type Rol, type Seccion } from './permisos'
import { armarSabores, type Sabor, type SaborBD } from './sabores'
import { agruparPersonas, useDeudasPendientes } from './deudas'
import { money } from './formato'
import { recibidoLocal, useCola, vendidoLocal } from './cola'
import { fechaBogota, fechaCorta, hace, hoyBogota, inicioMes, proximoViernes, sumarDias } from './fechas'

const REFRESCO = 60_000

async function leer<T>(p: PromiseLike<{ data: T | null; error: ErrorPostgrest | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new ErrorBD(error)
  return (data ?? []) as T
}

// ---------- Consultas ----------
export function useSabores() {
  const q = useQuery({
    queryKey: ['flavors-all'],
    queryFn: () => leer<SaborBD[]>(supabase.from('flavors').select('id, name, tipo, active, vida_util_meses')),
  })
  const todos = useMemo(() => armarSabores(q.data ?? []), [q.data])
  // `sabores`: lo que se ofrece para producir y vender. `todos`: incluye inactivos, para historial, métricas e informes.
  const sabores = useMemo(() => todos.filter((s) => s.activo), [todos])
  return { ...q, sabores, todos }
}

export function useConfig() {
  const q = useQuery({
    queryKey: ['config'],
    queryFn: () => leer<{ clave: string; valor: string }[]>(supabase.from('configuracion').select('clave, valor')),
  })
  const m: Record<string, string> = Object.fromEntries((q.data ?? []).map((c) => [c.clave, c.valor]))
  return {
    umbralBajo: Number(m.stock_bajo_umbral ?? 5),
    diasVence: Number(m.dias_alerta_vencimiento ?? 8),
    mapa: m,
  }
}

/** Los cuatro precios fijos (Gacha crema/agua, Principal crema/agua) salen de `configuracion`; solo el admin los edita.
 *  Devuelve NaN si la configuración aún no se ha cargado (nunca se inventa un precio). */
export function usePrecios(sede: 'principal' | 'gacha') {
  const { mapa } = useConfig()
  const crema = Number(mapa[`precio_${sede}_crema`])
  const agua = Number(mapa[`precio_${sede}_agua`])
  return { precioDe: (s: Sabor) => (s.tipo === 'Agua' ? agua : crema), base: { crema, agua } }
}

/** `stock_disponible` (migración 006): Principal ya descuenta lo que va en envíos por confirmar y, al confirmar,
 *  devuelve el sobrante / descuenta el extra. Gacha solo ve lo confirmado; lo que falta por confirmar es `en_camino`. */
interface FilaStock { flavor_id: string; sede: string; quantity_disponible: number; en_camino: number }
export function useStock() {
  return useQuery({
    queryKey: ['stock'],
    refetchInterval: REFRESCO,
    queryFn: () => leer<FilaStock[]>(supabase.from('stock_disponible').select('flavor_id, sede, quantity_disponible, en_camino')),
  })
}

/** Stock por "flavor_id|sede" tal como lo ve este celular (docs/04-offline.md): el disponible del servidor,
 *  menos lo vendido aquí que aún no se envía, y más lo que Gacha ya confirmó aquí sin señal.
 *  `enCamino` (por sabor): lo que va hacia Gacha y todavía no se confirma, sin lo ya confirmado en este celular. */
export function useStockMap() {
  const stock = useStock()
  const { items } = useCola()
  const { mapa, enCamino } = useMemo(() => {
    const m = new Map<string, number>()
    const camino = new Map<string, number>()
    const sumar = (k: string, q: number) => m.set(k, (m.get(k) ?? 0) + q)
    for (const s of stock.data ?? []) {
      m.set(`${s.flavor_id}|${s.sede}`, Number(s.quantity_disponible))
      if (s.sede === 'gacha' && Number(s.en_camino) > 0) camino.set(s.flavor_id, Number(s.en_camino))
    }
    for (const [k, q] of vendidoLocal(items)) sumar(k, -q)
    for (const [k, q] of recibidoLocal(items)) sumar(k, q)
    // Conteos hechos en este celular que el servidor aún no aplica: el stock mostrado ya queda en lo contado
    for (const i of items) {
      if (i.tipo !== 'conteo' || i.estado === 'enviada') continue
      for (const l of i.lineas) sumar(`${l.flavor_id}|${i.sede}`, l.contado - l.esperado)
    }
    for (const i of items) {
      if (i.tipo !== 'confirmacion' || i.estado === 'enviada') continue
      for (const l of i.lineas) camino.set(l.flavor_id, Math.max(0, (camino.get(l.flavor_id) ?? 0) - l.enviado))
    }
    return { mapa: m, enCamino: camino }
  }, [stock.data, items])
  return { mapa, enCamino, ...stock }
}

interface FilaVenta { flavor_id: string; sede: string; quantity: number; date: string }
function useVentasMes(mes: string) {
  return useQuery({
    queryKey: ['ventas-mes', mes],
    refetchInterval: REFRESCO,
    // Unidades por sabor, sede y día (sin precios, pagos ni quién vendió): el Panel es igual para todos los roles, incluido el Observador
    queryFn: async () => {
      const filas = await leer<{ flavor_id: string; sede: string; fecha: string; unidades: number }[]>(supabase.rpc('ventas_panel', { p_desde: mes }))
      return filas.map((f): FilaVenta => ({ flavor_id: f.flavor_id, sede: f.sede, quantity: Number(f.unidades), date: f.fecha }))
    },
  })
}

interface FilaProd { flavor_id: string; date: string; quantity: number }
function useUltimaProduccion() {
  return useQuery({
    queryKey: ['produccion-ultima'],
    queryFn: () => leer<FilaProd[]>(supabase.from('production_log').select('flavor_id, date, quantity').order('date', { ascending: false }).order('created_at', { ascending: false }).limit(300)),
  })
}

interface FilaLote { id: string; flavor_id: string; fecha_vencimiento: string }
function useLotesPorVencer(hoy: string, dias: number) {
  return useQuery({
    queryKey: ['lotes-vencen', hoy, dias],
    refetchInterval: REFRESCO * 10,
    queryFn: () => leer<FilaLote[]>(
      supabase.from('lotes').select('id, flavor_id, fecha_vencimiento').eq('estado', 'activo')
        .gte('fecha_vencimiento', hoy).lte('fecha_vencimiento', sumarDias(hoy, dias)).order('fecha_vencimiento'),
    ),
  })
}

export interface FilaEnvio { id: string; date: string; created_at: string; reception_items: { flavor_id: string; quantity_sent: number }[] }
export function useEnviosPendientes() {
  return useQuery({
    queryKey: ['envios-pendientes'],
    refetchInterval: REFRESCO,
    queryFn: () => leer<FilaEnvio[]>(
      supabase.from('receptions').select('id, date, created_at, reception_items(flavor_id, quantity_sent)').eq('status', 'pendiente').order('created_at'),
    ),
  })
}

/** Conteos recientes de las sedes que la persona puede ver (RLS por sede): apagan el recordatorio del viernes */
function useConteosRecientes() {
  return useQuery({
    queryKey: ['conteos', 'recientes'],
    refetchInterval: REFRESCO * 5,
    queryFn: () => leer<{ sede: string; creado_en: string }[]>(supabase.from('conteos').select('sede, creado_en').order('creado_en', { ascending: false }).limit(10)),
  })
}

interface FilaAlertaDB { id: string; tipo: string; titulo: string; detalle: string | null; ruta: string | null; creada_en: string }
/** Alertas guardadas en la base (diferencias de envío, pedidos incompletos). La política RLS ya filtra por rol. */
function useAlertasDB() {
  const lista = useQuery({
    queryKey: ['alertas-db'],
    refetchInterval: REFRESCO,
    queryFn: () => leer<FilaAlertaDB[]>(
      supabase.from('alertas').select('id, tipo, titulo, detalle, ruta, creada_en')
        .gte('creada_en', new Date(Date.now() - 14 * 86400000).toISOString()).order('creada_en', { ascending: false }).limit(30),
    ),
  })
  const leidas = useQuery({
    queryKey: ['alertas-leidas'],
    queryFn: () => leer<{ alerta_id: string }[]>(supabase.from('alertas_leidas').select('alerta_id')),
  })
  return { lista, leidas }
}

interface FilaPedido { id: string; creado_en: string; pedido_items: { cantidad: number }[] }
function usePedidosPendientes() {
  return useQuery({
    queryKey: ['pedidos-pendientes'],
    refetchInterval: REFRESCO,
    queryFn: () => leer<FilaPedido[]>(supabase.from('pedidos').select('id, creado_en, pedido_items(cantidad)').eq('estado', 'pedido').order('creado_en')),
  })
}

// ---------- Panel ----------
export interface TarjetaSabor {
  sabor: Sabor
  principal: number
  gacha: number
  total: number
  /** Helados que van hacia Gacha y todavía no se confirman (ya no están en Principal, aún no son de Gacha) */
  enCamino: number
  bajo: boolean
  hoy: number
  mes: number
  ultima: string
}

export function usePanel() {
  const hoy = hoyBogota()
  const mes = inicioMes(hoy)
  const { sabores, isPending: pendSab } = useSabores()
  const { umbralBajo } = useConfig()
  const { mapa: st, enCamino, ...stock } = useStockMap()
  const ventas = useVentasMes(mes)
  const prod = useUltimaProduccion()
  const { items: cola } = useCola()

  const datos = useMemo(() => {
    const hoyF = new Map<string, number>(), mesF = new Map<string, number>()
    let hoyP = 0, hoyG = 0
    const sumar = (flavor: string, sede: string, q: number, esHoy: boolean) => {
      mesF.set(flavor, (mesF.get(flavor) ?? 0) + q)
      if (!esHoy) return
      hoyF.set(flavor, (hoyF.get(flavor) ?? 0) + q)
      if (sede === 'principal') hoyP += q; else hoyG += q
    }
    for (const v of ventas.data ?? []) sumar(v.flavor_id, v.sede, Number(v.quantity), v.date === hoy)
    // Ventas hechas en este celular que el servidor aún no cuenta
    for (const i of cola) {
      if (i.tipo !== 'venta' || i.estado === 'enviada') continue
      const f = fechaBogota(i.creado)
      if (f >= mes) for (const l of i.lineas) sumar(l.flavor_id, i.sede, l.quantity, f === hoy)
    }
    const ult = new Map<string, FilaProd>()
    for (const p of prod.data ?? []) if (!ult.has(p.flavor_id)) ult.set(p.flavor_id, p)

    const tarjetas: TarjetaSabor[] = sabores.map((sabor) => {
      const principal = st.get(`${sabor.id}|principal`) ?? 0
      const gacha = st.get(`${sabor.id}|gacha`) ?? 0
      const camino = enCamino.get(sabor.id) ?? 0
      const u = ult.get(sabor.id)
      return {
        sabor, principal, gacha, enCamino: camino, total: principal + gacha,
        bajo: principal <= umbralBajo || gacha <= umbralBajo,
        hoy: hoyF.get(sabor.id) ?? 0, mes: mesF.get(sabor.id) ?? 0,
        ultima: u ? `${fechaCorta(u.date)} · ${u.quantity} u.` : 'Sin registro',
      }
    })
    const conVentaHoy = tarjetas.filter((t) => t.hoy > 0).sort((a, b) => b.hoy - a.hoy)
    const conVentaMes = tarjetas.filter((t) => t.mes > 0).sort((a, b) => b.mes - a.mes)
    return {
      tarjetas, hoyP, hoyG,
      saborDia: conVentaHoy[0] ?? null,
      masVendido: conVentaMes[0] ?? null,
      menosVendido: conVentaMes.length > 1 ? conVentaMes[conVentaMes.length - 1] : null,
      totalP: tarjetas.reduce((a, t) => a + t.principal, 0),
      totalG: tarjetas.reduce((a, t) => a + t.gacha, 0),
    }
  }, [sabores, st, enCamino, ventas.data, prod.data, umbralBajo, hoy, mes, cola])

  return { ...datos, umbralBajo, cargando: pendSab || stock.isPending || ventas.isPending, error: stock.isError && !stock.data ? stock.error : null, reintentar: () => void stock.refetch() }
}

// ---------- Alertas ----------
export type TipoAlerta = 'stock' | 'venc' | 'envio' | 'pedido' | 'conteo' | 'diferencia' | 'parcial' | 'deuda'

export interface Alerta {
  id: string
  tipo: TipoAlerta
  clave: 'stockP' | 'stockG' | 'venc' | 'envio' | 'pedido' | 'conteo' | 'diferencia' | 'parcial' | 'deuda' | 'envioAdmin'
  titulo: string
  texto: string
  chips: string[]
  cuando: string
  ir: string
  ruta: string | null
  /** 0 pedido de Gacha por despachar · 1 envío sin confirmar · 2 stock bajo · 3 las demás */
  prioridad: 0 | 1 | 2 | 3
  /** momento de la alerta (para ordenar de la más reciente a la más antigua dentro de su grupo) */
  ts: number
}

const PRIORIDAD: Record<Alerta['clave'], Alerta['prioridad']> = { pedido: 0, envio: 1, stockP: 2, stockG: 2, venc: 3, conteo: 3, diferencia: 3, parcial: 3, deuda: 3, envioAdmin: 3 }

const ORDEN: Record<Rol, Alerta['clave'][]> = {
  admin: ['stockP', 'stockG', 'venc', 'pedido', 'envio', 'deuda'],
  production: ['stockP', 'venc', 'pedido', 'conteo'],
  seller: ['envio', 'stockG', 'deuda', 'conteo'],
  observer: ['stockP', 'stockG'],
}

export function useAlertas() {
  const { perfil } = useAuth()
  const hoy = hoyBogota()
  const { sabores } = useSabores()
  const { umbralBajo, diasVence } = useConfig()
  const { mapa: stockMapa } = useStockMap()
  const lotes = useLotesPorVencer(hoy, diasVence)
  const envios = useEnviosPendientes()
  const pedidos = usePedidosPendientes()
  const { items: cola } = useCola()
  const deudas = useDeudasPendientes()
  const conteos = useConteosRecientes()
  const { lista: dbLista, leidas: dbLeidas } = useAlertasDB()

  const lista = useMemo<Alerta[]>(() => {
    if (!perfil) return []
    const rol = perfil.rol
    const puede = (s: Seccion) => perfil.permitidas.has(s)
    const ruta = (s: Seccion) => (puede(s) ? `/${s}` : null)
    const nombre = new Map(sabores.map((s) => [s.id, s.label]))
    const st = stockMapa

    const bajos = (sede: 'principal' | 'gacha') =>
      sabores.map((s) => ({ s, q: st.get(`${s.id}|${sede}`) ?? 0 })).filter((x) => x.q <= umbralBajo)
        .sort((a, b) => a.q - b.q).map((x) => `${x.s.label} · ${x.q}`)

    const out: Alerta[] = []
    const ahora = Date.now()
    for (const clave of ORDEN[rol]) {
      let a: Omit<Alerta, 'id' | 'prioridad' | 'ts'> | null = null
      let ts = ahora
      if (clave === 'stockP') {
        const chips = bajos('principal')
        if (chips.length) a = { tipo: 'stock', clave, titulo: 'Stock bajo en Principal', texto: '', chips, cuando: 'Hoy', ir: 'Producir', ruta: ruta('produccion') }
      } else if (clave === 'stockG') {
        const chips = bajos('gacha')
        if (chips.length) {
          const pide = rol === 'seller' ? { ir: 'Pedir', ruta: ruta('pedir') } : { ir: 'Enviar', ruta: ruta('envios') }
          a = { tipo: 'stock', clave, titulo: 'Se están acabando en Gacha', texto: '', chips, cuando: 'Hoy', ...pide }
        }
      } else if (clave === 'venc') {
        const chips = (lotes.data ?? []).map((l) => `${nombre.get(l.flavor_id) ?? 'Lote'} · ${fechaCorta(l.fecha_vencimiento)}`)
        if (chips.length) a = { tipo: 'venc', clave, titulo: `Lotes por vencer (${diasVence} días)`, texto: 'Véndelos primero.', chips, cuando: 'Hoy', ir: 'Ver', ruta: puede('produccion') ? '/produccion?ver=vencen' : null }
      } else if (clave === 'pedido') {
        const ps = pedidos.data ?? []
        if (ps.length) {
          const n = ps.reduce((a, p) => a + p.pedido_items.reduce((x, i) => x + i.cantidad, 0), 0)
          a = {
            tipo: 'pedido', clave, titulo: ps.length > 1 ? `${ps.length} pedidos de Gacha por despachar` : 'Pedido de Gacha por despachar',
            texto: `${n} helados · ${hace(ps[0].creado_en).toLowerCase()}`, chips: [], cuando: hace(ps[0].creado_en), ir: 'Despachar', ruta: puede('pedidos') ? '/pedidos?ver=despachar' : null,
          }
          ts = new Date(ps[ps.length - 1].creado_en).getTime()
        }
      } else if (clave === 'envio') {
        // Los que ya se confirmaron en este celular (aunque falte enviar la confirmación) dejan de estar por confirmar
        const yaConfirmados = new Set(cola.filter((i) => i.tipo === 'confirmacion').map((i) => (i.tipo === 'confirmacion' ? i.receptionId : '')))
        const es = (envios.data ?? []).filter((e) => !yaConfirmados.has(e.id))
        if (es.length) {
          const items = es.flatMap((e) => e.reception_items)
          const n = items.reduce((x, i) => x + i.quantity_sent, 0)
          const uno = es.length === 1 && items.length === 1
          a = {
            tipo: 'envio', clave, titulo: es.length > 1 ? `${es.length} envíos por confirmar` : 'Envío por confirmar',
            texto: uno ? `${n} ${nombre.get(items[0].flavor_id) ?? ''} llegaron de Principal` : `${n} helados llegaron de Principal`,
            chips: [], cuando: hace(es[0].created_at), ir: 'Confirmar', ruta: puede('envios') ? '/envios?ver=pend' : null,
          }
          ts = new Date(es[es.length - 1].created_at).getTime()
        }
      } else if (clave === 'deuda') {
        // Deudas fiadas con más de 7 días (solo campana: el diseño del Panel no las lleva)
        const viejas = agruparPersonas(deudas.data ?? []).filter((p) => p.dias > 7)
        if (viejas.length) {
          const p = viejas[0]
          a = {
            tipo: 'deuda', clave, titulo: viejas.length > 1 ? `${viejas.length} deudas con más de 7 días` : 'Deuda con más de 7 días',
            texto: viejas.length > 1 ? viejas.map((x) => `${x.nombre} (${money(x.monto)})`).join(', ') : `${p.nombre} debe ${money(p.monto)}`,
            chips: [], cuando: `Desde hace ${p.dias} días`, ir: 'Ver deudas', ruta: ruta('deudas'),
          }
          ts = ahora - p.dias * 86400000
        }
      } else if (clave === 'conteo') {
        // El recordatorio se apaga cuando la sede de la persona ya tiene un conteo reciente (aunque falte enviarlo desde este celular)
        const sedeMia = sedesDe(rol)[0]
        const hace5 = Date.now() - 5 * 86400000
        const contado = (conteos.data ?? []).some((c) => c.sede === sedeMia && new Date(c.creado_en).getTime() > hace5)
          || cola.some((i) => i.tipo === 'conteo' && i.sede === sedeMia && i.creado > hace5)
        if (!contado) a = { tipo: 'conteo', clave, titulo: 'Conteo del viernes', texto: `Próximo: ${proximoViernes(hoy)}`, chips: [], cuando: 'Cada viernes', ir: 'Contar', ruta: ruta('conteo') }
      }
      if (a) out.push({ ...a, id: `${a.clave}|${a.titulo}|${a.texto}|${a.chips.join(',')}`, prioridad: PRIORIDAD[a.clave], ts })
    }
    // Alertas de la base: diferencias de envío (admin) y pedidos que salieron incompletos (Venta y admin)
    for (const d of dbLista.data ?? []) {
      const clave = d.tipo === 'diferencia_envio' || d.tipo === 'diferencia_conteo' ? 'diferencia' : d.tipo === 'pedido_parcial' ? 'parcial' : d.tipo === 'envio_admin' ? 'envioAdmin' : null
      if (!clave) continue
      const destino = d.ruta?.split('?')[0].replace('/', '') as Seccion | undefined
      out.push({
        id: `db|${d.id}`, tipo: clave === 'envioAdmin' ? 'envio' : clave, clave, titulo: d.titulo, texto: d.detalle ?? '', chips: [], cuando: hace(d.creada_en),
        ir: 'Ver', ruta: destino && puede(destino) ? d.ruta : null, prioridad: PRIORIDAD[clave], ts: new Date(d.creada_en).getTime(),
      })
    }
    // Más importantes arriba; dentro de cada grupo, de la más reciente a la más antigua
    return out.sort((x, y) => x.prioridad - y.prioridad || y.ts - x.ts)
  }, [perfil, sabores, stockMapa, lotes.data, envios.data, pedidos.data, umbralBajo, diasVence, hoy, cola, dbLista.data, deudas.data, conteos.data])

  const { leidas: locales, marcar: marcarLocal, marcarTodas: marcarTodasLocal } = useLeidas()
  const leidas = useMemo(() => new Set([...locales, ...(dbLeidas.data ?? []).map((l) => `db|${l.alerta_id}`)]), [locales, dbLeidas.data])
  const qc = useQueryClient()

  // Las alertas de la base también quedan leídas en el servidor (alertas_leidas), para que sigan leídas en otros celulares
  async function guardarLeidasDB(ids: string[]) {
    const filas = ids.filter((i) => i.startsWith('db|')).map((i) => ({ alerta_id: i.slice(3) }))
    if (!filas.length || !perfil) return
    const { error } = await supabase.from('alertas_leidas').upsert(filas.map((f) => ({ ...f, user_id: perfil.userId })), { onConflict: 'alerta_id,user_id', ignoreDuplicates: true })
    if (!error) void qc.invalidateQueries({ queryKey: ['alertas-leidas'] })
  }
  const marcar = (id: string) => { marcarLocal(id); void guardarLeidasDB([id]) }
  const marcarTodas = () => { const ids = lista.map((a) => a.id); marcarTodasLocal(ids); void guardarLeidasDB(ids) }

  const sinLeer = lista.filter((a) => !leidas.has(a.id)).length
  return { alertas: lista, leidas, sinLeer, marcar, marcarTodas }
}

// ---------- Estado "leída" (por celular) ----------
const LLAVE = 'morasul-alertas-leidas'
let leidasSet: Set<string> = (() => {
  try { return new Set<string>(JSON.parse(localStorage.getItem(LLAVE) ?? '[]')) } catch { return new Set() }
})()
const oyentes = new Set<() => void>()
function guardar(s: Set<string>) {
  leidasSet = s
  try { localStorage.setItem(LLAVE, JSON.stringify([...s].slice(-200))) } catch { /* sin almacenamiento */ }
  oyentes.forEach((f) => f())
}
function useLeidas() {
  const leidas = useSyncExternalStore((cb) => { oyentes.add(cb); return () => { oyentes.delete(cb) } }, () => leidasSet)
  return {
    leidas,
    marcar: (id: string) => guardar(new Set(leidasSet).add(id)),
    marcarTodas: (ids: string[]) => guardar(new Set([...leidasSet, ...ids])),
  }
}
