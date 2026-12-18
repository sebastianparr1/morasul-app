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
  vida_util_meses: number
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
        .select('id, codigo, flavor_id, fecha_fabricacion, tanda, cantidad, fecha_vencimiento, vida_util_meses, estado, motivo_retiro, cantidad_retirada, created_at, created_by')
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

/** Cuántas unidades sumó cada registro de producción a cada lote (migración 023). Un lote "de una mezcla" puede tener varios. */
export interface Aporte {
  id: string
  lote_id: string
  cantidad: number
  fecha: string
  created_at: string
  created_by: string | null
  /** código del lote del que vino, si el aporte llegó por una unión */
  desde_lote: string | null
}

export function useAportes() {
  return useQuery({
    queryKey: ['aportes'],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lote_aportes').select('id, lote_id, cantidad, fecha, created_at, created_by, desde_lote')
        .order('created_at', { ascending: true }).limit(5000)
      if (error) throw new Error(error.message)
      return (data ?? []) as Aporte[]
    },
  })
}

/** Lotes activos de un sabor a los que se puede sumar producción (fabricados en los últimos 14 días) */
export const DIAS_PARA_SUMAR = 14
export function lotesParaSumar(lotes: Lote[], flavorId: string, hoy: string): Lote[] {
  const desde = restarDias(hoy, DIAS_PARA_SUMAR)
  return lotes.filter((l) => l.flavor_id === flavorId && l.estado === 'activo' && l.fecha_fabricacion >= desde)
    .sort((a, b) => (a.fecha_fabricacion < b.fecha_fabricacion ? 1 : a.fecha_fabricacion > b.fecha_fabricacion ? -1 : a.created_at < b.created_at ? 1 : -1))
}
function restarDias(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d - n))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`
}

/** Cómo quedaría un lote al unirlo: fecha más antigua, vencimiento desde ahí y código con esa fecha (los lotes viejos conservan el suyo). */
export function resultadoUnion(destino: Lote, todos: Lote[], vidaMeses: number) {
  const fecha = todos.reduce((m, l) => (l.fecha_fabricacion < m ? l.fecha_fabricacion : m), destino.fecha_fabricacion)
  const vence = sumarMeses(fecha, vidaMeses)
  const num = destino.codigo.match(/^L(\d+) V /)?.[1]
  const codigo = num ? textoLote(Number(num), vence) : destino.codigo
  return { fecha, vence, codigo, cantidad: todos.reduce((a, l) => a + l.cantidad, 0) }
}
