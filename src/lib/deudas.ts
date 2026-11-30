import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { diasHasta } from './lotes'
import { hoyBogota, fechaBogota } from './fechas'
import type { Sede } from './permisos'

export interface FilaDeuda {
  id: string
  sede: Sede
  nombre: string
  monto: number
  estado: 'pendiente' | 'pagada'
  creada_en: string
  pagada_en: string | null
  pagada_metodo: 'efectivo' | 'nequi' | 'llave' | null
  sales_orders: { sales_log: { flavor_id: string; quantity: number; unit_price: number }[] } | null
}

const COLUMNAS = 'id, sede, nombre, monto, estado, creada_en, pagada_en, pagada_metodo, sales_orders(sales_log(flavor_id, quantity, unit_price))'

/** Deudas por cobrar (fiado). Hasta que marquen "Ya pagó" el dinero no cuenta en las ventas. */
export function useDeudasPendientes() {
  return useQuery({
    queryKey: ['deudas', 'pendientes'],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('deudas').select(COLUMNAS).eq('estado', 'pendiente').order('creada_en')
      if (error) throw new Error(error.message)
      return (data ?? []) as unknown as FilaDeuda[]
    },
  })
}

export function useDeudasPagadas() {
  return useQuery({
    queryKey: ['deudas', 'pagadas'],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('deudas').select(COLUMNAS).eq('estado', 'pagada').order('pagada_en', { ascending: false }).limit(30)
      if (error) throw new Error(error.message)
      return (data ?? []) as unknown as FilaDeuda[]
    },
  })
}

/** Una persona = mismo nombre (sin importar mayúsculas, tildes ni espacios) en la misma sede */
export const claveNombre = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

export interface Persona {
  clave: string
  nombre: string
  sede: Sede
  deudas: FilaDeuda[]
  monto: number
  unidades: number
  dias: number // días desde la deuda más vieja
  lineas: Map<string, { cantidad: number; monto: number }> // por sabor
}

export function agruparPersonas(deudas: FilaDeuda[]): Persona[] {
  const hoy = hoyBogota()
  const m = new Map<string, Persona>()
  for (const d of deudas) {
    const clave = `${d.sede}|${claveNombre(d.nombre)}`
    let p = m.get(clave)
    if (!p) { p = { clave, nombre: d.nombre.trim(), sede: d.sede, deudas: [], monto: 0, unidades: 0, dias: 0, lineas: new Map() }; m.set(clave, p) }
    p.deudas.push(d)
    p.monto += d.monto
    p.dias = Math.max(p.dias, diasHasta(hoy, fechaBogota(new Date(d.creada_en).getTime())))
    for (const l of d.sales_orders?.sales_log ?? []) {
      p.unidades += l.quantity
      const x = p.lineas.get(l.flavor_id) ?? { cantidad: 0, monto: 0 }
      x.cantidad += l.quantity
      x.monto += l.quantity * Number(l.unit_price)
      p.lineas.set(l.flavor_id, x)
    }
  }
  return [...m.values()].sort((a, b) => b.dias - a.dias)
}

export const textoEdad = (dias: number) => (dias <= 0 ? 'desde hoy' : dias === 1 ? 'desde ayer' : `hace ${dias} días`)
