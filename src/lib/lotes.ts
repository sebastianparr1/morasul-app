import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'

export interface Lote {
  id: string
  codigo: string
  flavor_id: string
  fecha_fabricacion: string
  tanda: number
  cantidad: number
  fecha_vencimiento: string
  estado: 'activo' | 'retirado'
  motivo_retiro: string | null
  cantidad_retirada: number | null
  created_at: string
  /** quién registró el lote (Producción solo puede eliminar los suyos) */
  created_by: string | null
}

export function useLotes() {
  return useQuery({
    queryKey: ['lotes'],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lotes')
        .select('id, codigo, flavor_id, fecha_fabricacion, tanda, cantidad, fecha_vencimiento, estado, motivo_retiro, cantidad_retirada, created_at, created_by')
        .order('fecha_fabricacion', { ascending: false }).order('created_at', { ascending: false }).limit(2000)
      if (error) throw new Error(error.message)
      return (data ?? []) as Lote[]
    },
  })
}

/** Número que tendrá el próximo lote (solo vista previa; el definitivo lo asigna el servidor al registrar) */
export function useProximoNumero() {
  return useQuery({
    queryKey: ['proximo-lote'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('proximo_numero_lote')
      if (error) throw new Error(error.message)
      return Number(data)
    },
  })
}

const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC']

/** Suma meses como Postgres: el día se ajusta al fin de mes (30 nov + 3 meses = 28 feb). */
export function sumarMeses(iso: string, meses: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const t = m - 1 + meses
  const ay = y + Math.floor(t / 12)
  const am = ((t % 12) + 12) % 12
  const ultimo = new Date(Date.UTC(ay, am + 1, 0)).getUTCDate()
  return `${ay}-${String(am + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`
}

/** "L001 V 20 FEB 2027": igual que texto_lote() en la base (docs/03-base-de-datos.md) */
export function textoLote(n: number, venceIso: string): string {
  const [y, m, d] = venceIso.split('-').map(Number)
  const num = n < 1000 ? String(n).padStart(3, '0') : String(n)
  return `L${num} V ${String(d).padStart(2, '0')} ${MESES[m - 1]} ${y}`
}

/** Los lotes anteriores conservan su código viejo (L261126-CMO-1) y se marcan "Lote anterior" */
export const esLoteNuevo = (codigo: string) => /^L\d{3,} V /.test(codigo)
export const numeroLote = (codigo: string) => codigo.match(/^L(\d+) V /)?.[1] ?? ''

const utc = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) }
export const diasHasta = (iso: string, hoy: string): number => Math.round((utc(iso) - utc(hoy)) / 86400000)

const MES_MIN = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/** '2027-02-20' → '20 feb 2027' (sin año si es el año de hoy) */
export function fechaLote(iso: string, hoy: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MES_MIN[m - 1]}${String(y) === hoy.slice(0, 4) ? '' : ' ' + y}`
}
