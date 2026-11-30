import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { hoyBogota, sumarDias } from './fechas'

/** Categorías fijas (docs/01) con los colores de design/Gastos.dc.html */
export const CATEGORIAS = [
  { id: 'ingredientes', label: 'Ingredientes', bg: '#DDF0C2', dot: '#4F7F1A' },
  { id: 'empaques', label: 'Empaques', bg: '#FFE3B8', dot: '#C77A12' },
  { id: 'transporte', label: 'Transporte', bg: '#D6E4F7', dot: '#2F6DB5' },
  { id: 'servicios', label: 'Servicios', bg: '#FFF1A0', dot: '#B89400' },
  { id: 'arreglos', label: 'Arreglos', bg: '#E8D5C4', dot: '#8A5A33' },
  { id: 'otros', label: 'Otros', bg: '#E4E1EE', dot: '#6B6490' },
] as const
export const categoria = (id: string) => CATEGORIAS.find((c) => c.id === id) ?? CATEGORIAS[5]

export interface Gasto {
  id: string
  fecha: string
  sede: 'principal' | 'gacha'
  categoria: string
  concepto: string
  monto: number
  origen: 'efectivo' | 'nequi'
  foto_path: string | null
  creado_por: string | null
  creado_en: string
  editado: boolean
  anulado: boolean
  motivo_cambio: string | null
}

/** Gastos de los últimos 90 días, sin anulados. RLS ya limita a la sede de cada rol (el admin ve las dos). */
export function useGastos() {
  const hoy = hoyBogota()
  return useQuery({
    queryKey: ['gastos', hoy],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('gastos')
        .select('id, fecha, sede, categoria, concepto, monto, origen, foto_path, creado_por, creado_en, editado, anulado, motivo_cambio')
        .eq('anulado', false).gte('fecha', sumarDias(hoy, -90))
        .order('fecha', { ascending: false }).order('creado_en', { ascending: false }).limit(500)
      if (error) throw new Error(error.message)
      return (data ?? []) as Gasto[]
    },
  })
}

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** Quincenas: 1–15 y 16–fin de mes (CLAUDE.md) */
export function quincena(hoy: string): { desde: string; hasta: string; titulo: string } {
  const [y, m, d] = hoy.split('-').map(Number)
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const primera = d <= 15
  const pad = (n: number) => String(n).padStart(2, '0')
  const dia1 = primera ? 1 : 16
  const dia2 = primera ? 15 : ultimo
  return { desde: `${y}-${pad(m)}-${pad(dia1)}`, hasta: `${y}-${pad(m)}-${pad(dia2)}`, titulo: `Quincena ${dia1} – ${dia2} ${MES[m - 1]}` }
}
