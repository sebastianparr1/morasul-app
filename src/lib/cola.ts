// Cola sin señal (docs/04-offline.md). Cada venta y cada corrección se guarda primero en IndexedDB con un UUID
// generado en el celular. El servidor (registrar_venta / corregir_venta) ignora un UUID que ya recibió,
// así que reenviar —por un corte, un cierre de la app o un doble toque— nunca duplica.
import { useSyncExternalStore } from 'react'
import { createStore, get, set } from 'idb-keyval'
import { supabase } from './supabase'
import { queryClient } from './queryClient'
import type { Sede } from './permisos'
import type { AjustesEnvio } from './ajustes'

/** `unit_price` = lo que se cobra. `lista` = precio de lista (solo para mostrar). `excepcion` = motivo, si el precio no es el de lista. */
export interface LineaVenta { flavor_id: string; label: string; quantity: number; unit_price: number; lista?: number; excepcion?: string; excepcionPor?: string }
export interface Pagos { efectivo: number; nequi: number; llave: number }
export type EstadoItem = 'por_enviar' | 'enviada' | 'error'

interface Comun {
  id: string // UUID generado en el celular
  creado: number // ms; hora real de la acción aunque llegue tarde
  estado: EstadoItem
  error?: string
  usuarioId: string
  usuario: string
}
interface BaseVenta extends Comun {
  sede: Sede; lineas: LineaVenta[]; pagos: Pagos
  /** Lo realmente cobrado = subtotal − descuento. Los pagos suman esto. */
  total: number
  /** Suma de las líneas a lo que se cobra, antes del descuento */
  subtotal?: number
  /** Descuento sobre el total, en pesos */
  descuento?: number
  /** Lo que se manda al servidor: el descuento nuevo, o `quitar` (solo al corregir). Sin esto, el servidor conserva el descuento que ya tenía. */
  ajustes?: AjustesEnvio
}
export interface ItemVenta extends BaseVenta {
  tipo: 'venta'
  /** Nombre de quien se lleva los helados fiados: el stock baja, el dinero no cuenta hasta "Ya pagó" (pagos en 0) */
  fiado?: string
}
export interface ItemCorreccion extends BaseVenta {
  tipo: 'correccion'
  ventaId: string // UUID del celular de la venta, o id de la orden si ya estaba en el servidor
  motivo: string
}
/** Eliminar una venta = anularla con registro (anular_venta): deja de contar y queda anotada con el motivo. Funciona sin señal. */
export interface ItemAnulacion extends Comun {
  tipo: 'anulacion'
  sede: Sede
  ventaId: string // UUID del celular de la venta, o id de la orden si ya estaba en el servidor
  motivo: string
  total: number
  lineas: LineaVenta[]
}
/** Gacha confirma lo recibido de un envío. Funciona sin señal; una diferencia no bloquea. */
export interface LineaEnvio { flavor_id: string; label: string; enviado: number; recibido: number }
export interface ItemConfirmacion extends Comun {
  tipo: 'confirmacion'
  receptionId: string
  lineas: LineaEnvio[]
  motivo: string | null // obligatorio en pantalla si hay diferencia
}
/** Pedido de Gacha a Principal. */
export interface ItemPedido extends Comun {
  tipo: 'pedido'
  lineas: { flavor_id: string; label: string; cantidad: number }[]
}
/** Gasto. El UUID es el id del gasto. La foto del recibo (opcional) se guarda aquí y se sube cuando hay señal. */
export interface ItemGasto extends Comun {
  tipo: 'gasto'
  sede: Sede
  categoria: string
  concepto: string
  monto: number
  origen: 'efectivo' | 'nequi'
  foto?: Blob | null
  fotoPath?: string
}
/** "Ya pagó": paga completas todas las deudas de una persona. El dinero cuenta el día en que se marca. */
export interface ItemPagoDeuda extends Comun {
  tipo: 'pago_deuda'
  deudaIds: string[]
  nombre: string
  sede: Sede
  monto: number
  metodo: 'efectivo' | 'nequi' | 'llave'
}
/** Conteo de una sede. `esperado` = stock_disponible que vio el celular al contar. Funciona sin señal. */
export interface LineaConteo { flavor_id: string; label: string; esperado: number; contado: number; loteId?: string | null }
export interface ItemConteo extends Comun {
  tipo: 'conteo'
  sede: Sede
  /** 'viernes': las diferencias se aplican solas y avisan al admin. 'inicial' (solo admin): fija el inventario sin alertas. */
  modo: 'viernes' | 'inicial'
  lineas: LineaConteo[]
}
export type ItemCola = ItemVenta | ItemCorreccion | ItemAnulacion | ItemConfirmacion | ItemPedido | ItemGasto | ItemPagoDeuda | ItemConteo

interface Snap { items: ItemCola[]; cargada: boolean; sincronizando: boolean }

const almacen = createStore('morasul', 'cola')
let items: ItemCola[] = []
let cargada = false
let sincronizando = false
let snap: Snap = { items, cargada, sincronizando }
const oyentes = new Set<() => void>()

function emitir() {
  snap = { items, cargada, sincronizando }
  oyentes.forEach((f) => f())
}
async function guardar() {
  try { await set('items', items, almacen) } catch { /* sin IndexedDB (modo privado): queda solo en memoria */ }
}

let resolverListo!: () => void
const listo = new Promise<void>((r) => { resolverListo = r })

export async function iniciarCola() {
  try { items = ((await get('items', almacen)) as ItemCola[] | undefined) ?? [] } catch { items = [] }
  const hace1Dia = Date.now() - 24 * 3600 * 1000
  items = items.filter((i) => !(i.estado === 'enviada' && i.creado < hace1Dia))
  cargada = true
  emitir()
  resolverListo()
  void sincronizar()
}

export function useCola(): Snap {
  return useSyncExternalStore((cb) => { oyentes.add(cb); return () => { oyentes.delete(cb) } }, () => snap)
}

export async function encolar(item: ItemCola) {
  await listo
  items = [...items, item]
  emitir()
  await guardar()
  void sincronizar()
}

function cambiar(id: string, patch: Partial<ItemCola>) {
  items = items.map((i) => (i.id === id ? ({ ...i, ...patch } as ItemCola) : i))
  emitir()
  void guardar()
}

export function reintentar(id?: string) {
  items = items.map((i) => ((id ? i.id === id : i.estado === 'error') ? { ...i, estado: 'por_enviar', error: undefined } : i))
  emitir()
  void guardar()
  void sincronizar()
}

// ---------- Envío ----------
function esFalloDeRed(e: { message?: string; code?: string } | null, status: number): boolean {
  if (!navigator.onLine || status === 0 || status >= 500) return true
  const m = (e?.message ?? '').toLowerCase()
  return /failed to fetch|networkerror|load failed|network request failed|timeout|jwt expired|fetch/.test(m) || e?.code === 'PGRST301'
}

function traducir(msg: string): string {
  if (/No tienes permiso/i.test(msg)) return 'Tu usuario no tiene permiso para esto.'
  if (/Venta no encontrada/i.test(msg)) return 'No se encontró la venta.'
  return msg
}

async function enviar(i: ItemCola): Promise<'red' | { ok: true } | { ok: false; error: string }> {
  let res
  try {
    if (i.tipo === 'venta' || i.tipo === 'correccion') {
      const lineas = i.lineas.map((l) => ({ flavor_id: l.flavor_id, quantity: l.quantity, unit_price: l.unit_price, ...(l.excepcion ? { excepcion_motivo: l.excepcion } : {}) }))
      // El descuento viaja en el mismo envío (mismo UUID): reenviar nunca lo duplica. El servidor vuelve a validar permisos y montos.
      const aj = i.ajustes ? { p_ajustes: 'quitar' in i.ajustes ? { quitar: true } : { descuento: i.ajustes.descuento, descuento_pct: i.ajustes.pct, motivo: i.ajustes.motivo } } : {}
      res = i.tipo === 'venta' && i.fiado
        ? await supabase.rpc('registrar_fiado', {
          p_client_id: i.id, p_sede: i.sede, p_creada: new Date(i.creado).toISOString(), p_lines: lineas, p_nombre: i.fiado, ...aj,
        })
        : i.tipo === 'venta'
        ? await supabase.rpc('registrar_venta', {
          p_client_id: i.id, p_sede: i.sede, p_creada: new Date(i.creado).toISOString(), p_lines: lineas,
          p_cash: i.pagos.efectivo, p_nequi: i.pagos.nequi, p_llave: i.pagos.llave, p_observation: null, ...aj,
        })
        : await supabase.rpc('corregir_venta', {
          p_correccion_id: i.id, p_venta_id: i.ventaId, p_lines: lineas,
          p_cash: i.pagos.efectivo, p_nequi: i.pagos.nequi, p_llave: i.pagos.llave, p_motivo: i.motivo, p_cuando: new Date(i.creado).toISOString(), ...aj,
        })
    } else if (i.tipo === 'anulacion') {
      res = await supabase.rpc('anular_venta', { p_anulacion_id: i.id, p_venta_id: i.ventaId, p_motivo: i.motivo, p_cuando: new Date(i.creado).toISOString() })
    } else if (i.tipo === 'confirmacion') {
      const dif = i.lineas.filter((l) => l.recibido !== l.enviado)
      res = await supabase.rpc('confirmar_envio', {
        p_confirm_id: i.id, p_reception_id: i.receptionId,
        p_items: i.lineas.map((l) => ({ flavor_id: l.flavor_id, quantity_received: l.recibido })),
        p_motivo: i.motivo, p_cuando: new Date(i.creado).toISOString(),
        p_detalle: dif.length ? dif.map((l) => `${l.label}: enviados ${l.enviado}, llegaron ${l.recibido}`).join(' · ') : null,
      })
    } else if (i.tipo === 'pedido') {
      res = await supabase.rpc('crear_pedido', {
        p_client_id: i.id, p_items: i.lineas.map((l) => ({ flavor_id: l.flavor_id, cantidad: l.cantidad })), p_creada: new Date(i.creado).toISOString(),
      })
    } else if (i.tipo === 'conteo') {
      const items = i.lineas.map((l) => ({ flavor_id: l.flavor_id, esperado: l.esperado, contado: l.contado, lote_id: l.loteId ?? null }))
      const dif = i.lineas.filter((l) => l.contado !== l.esperado)
      res = i.modo === 'inicial'
        ? await supabase.rpc('registrar_conteo_inicial', { p_id: i.id, p_sede: i.sede, p_creado: new Date(i.creado).toISOString(), p_items: items })
        : await supabase.rpc('registrar_conteo', {
          p_id: i.id, p_sede: i.sede, p_creado: new Date(i.creado).toISOString(), p_items: items,
          p_detalle: dif.length ? `${i.sede === 'gacha' ? 'Gacha' : 'Principal'}: ${dif.map((l) => `${l.label} ${Math.abs(l.contado - l.esperado)} ${l.contado < l.esperado ? 'menos' : 'más'}`).join(' · ')}` : null,
        })
    } else if (i.tipo === 'pago_deuda') {
      res = await supabase.rpc('pagar_deudas', { p_deuda_ids: i.deudaIds, p_metodo: i.metodo, p_cuando: new Date(i.creado).toISOString() })
    } else {
      // Gasto: primero la foto (si hay), luego el gasto. El nombre de la foto lleva el UUID, así que repetir la subida es seguro.
      let path = i.fotoPath ?? null
      if (i.foto && !path) {
        const destino = `${i.usuarioId}/${i.id}.jpg`
        const { error: eFoto } = await supabase.storage.from('recibos').upload(destino, i.foto, { contentType: 'image/jpeg', upsert: true })
        if (eFoto) {
          if (!navigator.onLine || /fetch|network|Load failed|timeout/i.test(eFoto.message)) return 'red'
          return { ok: false, error: 'No se pudo subir la foto del recibo: ' + eFoto.message }
        }
        path = destino
        cambiar(i.id, { fotoPath: destino } as Partial<ItemCola>)
      }
      res = await supabase.rpc('registrar_gasto', {
        p_id: i.id, p_sede: i.sede, p_categoria: i.categoria, p_concepto: i.concepto, p_monto: i.monto, p_origen: i.origen,
        p_foto_path: path, p_creado: new Date(i.creado).toISOString(),
      })
    }
  } catch {
    return 'red'
  }
  if (!res.error) return { ok: true }
  if (esFalloDeRed(res.error, res.status)) return 'red'
  return { ok: false, error: traducir(res.error.message) }
}

async function refrescar(tipo: ItemCola['tipo']) {
  const claves = tipo === 'confirmacion' ? ['stock', 'envios-pendientes', 'envios-hist', 'alertas-db']
    : tipo === 'pedido' ? ['pedidos', 'pedidos-pendientes']
    : tipo === 'gasto' ? ['gastos']
    : tipo === 'pago_deuda' ? ['deudas']
    : tipo === 'conteo' ? ['stock', 'conteos', 'alertas-db']
    : ['stock', 'ventas-mes', 'ventas-hist', 'deudas']
  await Promise.all(claves.map((k) => queryClient.invalidateQueries({ queryKey: [k] })))
}

let corriendo = false
export async function sincronizar() {
  await listo
  if (corriendo || !navigator.onLine) return
  const { data } = await supabase.auth.getSession()
  const uid = data.session?.user.id
  if (!uid) return
  corriendo = true
  sincronizando = true
  emitir()
  try {
    for (;;) {
      const sig = items
        .filter((i) => i.usuarioId === uid && i.estado === 'por_enviar')
        .sort((a, b) => a.creado - b.creado)[0]
      if (!sig) break
      if (sig.tipo === 'correccion' || sig.tipo === 'anulacion') {
        const venta = items.find((x) => x.id === sig.ventaId)
        if (venta?.estado === 'error') {
          cambiar(sig.id, { estado: 'error', error: 'La venta original no se pudo enviar.' })
          continue
        }
      }
      const r = await enviar(sig)
      if (r === 'red') break
      if (r.ok) {
        await refrescar(sig.tipo)
        cambiar(sig.id, sig.tipo === 'gasto' ? { estado: 'enviada', error: undefined, foto: null } as Partial<ItemCola> : { estado: 'enviada', error: undefined })
      } else {
        cambiar(sig.id, { estado: 'error', error: r.error })
      }
    }
  } finally {
    corriendo = false
    sincronizando = false
    emitir()
  }
}

// Disparadores: volver la señal, volver a la app y un latido mientras haya pendientes
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { void sincronizar() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void sincronizar() })
  setInterval(() => { if (items.some((i) => i.estado === 'por_enviar')) void sincronizar() }, 20_000)
}

/** Unidades vendidas en este celular que el servidor todavía no cuenta. Clave: "flavor_id|sede". */
export function vendidoLocal(lista: ItemCola[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const i of lista) {
    if (i.tipo !== 'venta' || i.estado === 'enviada') continue
    for (const l of i.lineas) m.set(`${l.flavor_id}|${i.sede}`, (m.get(`${l.flavor_id}|${i.sede}`) ?? 0) + l.quantity)
  }
  return m
}

/** Helados que Gacha ya confirmó en este celular pero el servidor todavía no cuenta. Clave: "flavor_id|gacha". */
export function recibidoLocal(lista: ItemCola[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const i of lista) {
    if (i.tipo !== 'confirmacion' || i.estado === 'enviada') continue
    for (const l of i.lineas) m.set(`${l.flavor_id}|gacha`, (m.get(`${l.flavor_id}|gacha`) ?? 0) + l.recibido)
  }
  return m
}
