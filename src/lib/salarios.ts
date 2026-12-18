// Salarios del mes: todo se calcula en el servidor (salarios_mes, solo admin). Aquí solo se pide y se guarda la última cifra para verla sin señal.
import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'

export interface Salarios {
  mes: string; desde: string; hasta: string; en_curso: boolean; calculado_en: string
  produccion: { helados: number; lotes: number; valor_por_helado: number; salario: number }
  recaudado: { total: number; sedes: Record<'principal' | 'gacha', { ventas: number; deudas_cobradas: number; total: number }> }
  admin: { porcentaje: number; salario: number }
  queda_morasul: number
  gastos: { total: number; cantidad: number; sin_registro: boolean; parcial: boolean; desde: string | null }
}

/** mes: 'YYYY-MM-01'. La cifra se guarda en el celular (cola de consultas) y se borra al cerrar sesión. */
export function useSalarios(mes: string) {
  return useQuery({
    queryKey: ['salarios', mes],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('salarios_mes', { p_mes: mes })
      if (error) throw new Error(error.message)
      return data as Salarios
    },
  })
}
