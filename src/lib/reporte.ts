// Datos de Métricas e Informes. Todo sale de la función SQL `reporte_periodo` (la misma que usa el informe quincenal),
// así que la pantalla y el PDF siempre dicen lo mismo.
import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { diasEntre, sumarDias } from './fechas'
import type { Sede } from './permisos'
import type { AjustesPrecio } from './ajustes'

export interface DiaSede {
  fecha: string; sede: Sede; unidades: number; ordenes: number; ventas_total: number
  efectivo: number; nequi: number; llave: number; sin_desglose: number
}
export interface EfectivoSede { ventas_efectivo: number; deudas_efectivo: number; gastos_efectivo: number; esperado: number; digital: number }
export interface GastoR { id: string; fecha: string; sede: Sede; categoria: string; concepto: string; monto: number; origen: 'efectivo' | 'nequi'; por: string | null; editado: boolean }
export interface Linea { flavor_id: string; quantity: number; unit_price: number }
export interface Snapshot { total: number; efectivo: number; nequi: number; llave: number; lineas: Linea[]; anulada?: boolean; deuda_cancelada?: { nombre: string; monto: number }[] }

/** Una venta eliminada queda con total 0 y sin helados (anular_venta); el registro conserva cómo era */
export const esEliminacion = (c: { despues: Snapshot }) => c.despues.anulada === true || (Number(c.despues.total) === 0 && c.despues.lineas.length === 0)

export interface Reporte {
  periodo: { desde: string; hasta: string }
  primera_orden: string | null
  /** Los gastos se registran desde la nueva etapa: antes no hay registro (no es $0) */
  gastos_registro: { desde: string | null; sin_registro: boolean; parcial: boolean }
  efectivo: Record<Sede, EfectivoSede>
  dias: DiaSede[]
  /** Ventas brutas, rebajas por excepción de precio, descuentos y ventas netas (migración 022). Informes anteriores no lo traen. */
  ajustes_precio?: AjustesPrecio
  sabores: { flavor_id: string; sede: Sede; unidades: number; dinero: number }[]
  gastos: GastoR[]
  recaudos: { id: string; sede: Sede; hasta: string; esperado: number; recogido: number; diferencia: number; nota: string | null }[]
  deudas: {
    cobradas: { sede: Sede; monto: number; personas: number }[]
    nuevas: number
    pendientes_al_cierre: { nombre: string; sede: Sede; monto: number; desde: string }[]
  }
  auditoria: {
    correcciones_venta: { id: string; cuando: string; por: string | null; motivo: string; sede: Sede; fecha_venta: string; antes: Snapshot; despues: Snapshot }[]
    cambios_gasto: { id: string; cuando: string; por: string | null; tipo: 'edicion' | 'anulacion'; motivo: string; concepto: string; sede: Sede; antes: { monto: number }; despues: { monto: number } | null }[]
    ajustes_inventario: { id: string; cuando: string; flavor_id: string; sede: Sede; antes: number; despues: number; motivo: string; por: string | null }[]
    conteos: { id: string; fecha: string; sede: Sede; tipo: 'viernes' | 'inicial'; por: string | null; sabores: number; diferencias: number; contado: number }[]
    envios_diferencia: { reception_id: string; fecha_envio: string; estado: string; confirmado_en: string | null; por: string | null; motivo: string | null; flavor_id: string; enviado: number; recibido: number | null; diferencia: number }[]
    acciones_envio: { id: string; fecha_envio: string; tipo: 'confirmado_por_admin' | 'devuelto'; por: string | null; cuando: string; motivo: string }[]
  }
  sabores_info: { id: string; name: string; tipo: string; active: boolean }[]
  usuarios: Record<string, string>
  meta?: { automatico: boolean; generado_por: string | null; generado: string }
}

export type FiltroSede = 'A' | Sede

export function useReporte(desde: string, hasta: string, activo = true) {
  return useQuery({
    queryKey: ['reporte', desde, hasta],
    enabled: activo && desde <= hasta,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('reporte_periodo', { p_desde: desde, p_hasta: hasta })
      if (error) throw new Error(error.message)
      return data as Reporte
    },
  })
}

const suma = <T,>(arr: T[], f: (x: T) => number) => arr.reduce((a, x) => a + f(x), 0)
const incluye = (f: FiltroSede, s: Sede) => f === 'A' || f === s

/** Totales del reporte para una sede (o ambas). "Dinero" = lo que entró: ventas cobradas + deudas cobradas + ventas anteriores sin desglose. */
export function resumir(r: Reporte, filtro: FiltroSede) {
  const dias = r.dias.filter((d) => incluye(filtro, d.sede))
  const efectivo = suma(dias, (d) => d.efectivo), nequi = suma(dias, (d) => d.nequi), llave = suma(dias, (d) => d.llave), sinDesglose = suma(dias, (d) => d.sin_desglose)
  const sedes = (['principal', 'gacha'] as Sede[]).filter((s) => incluye(filtro, s))
  const ef = sedes.map((s) => r.efectivo[s])
  const gastos = r.gastos.filter((g) => incluye(filtro, g.sede))
  const ordenes = suma(dias, (d) => d.ordenes), ventasTotal = suma(dias, (d) => d.ventas_total)
  return {
    dinero: efectivo + nequi + llave + sinDesglose, efectivo, nequi, llave, sinDesglose,
    unidades: suma(dias, (d) => d.unidades), ordenes, ticket: ordenes ? ventasTotal / ordenes : 0,
    /** Misma fórmula del Recaudo: efectivo vendido + deudas cobradas en efectivo − gastos pagados en efectivo */
    aRecoger: suma(ef, (e) => e.esperado),
    efectivoBruto: suma(ef, (e) => e.ventas_efectivo + e.deudas_efectivo),
    gastosEfectivo: suma(ef, (e) => e.gastos_efectivo),
    gastos, gastosTotal: suma(gastos, (g) => g.monto),
  }
}

/** Dinero por día y sede, con todos los días del período (los que no tuvieron ventas, en 0) */
export function serieDiaria(r: Reporte) {
  const { desde, hasta } = r.periodo
  const n = diasEntre(desde, hasta)
  const out: { fecha: string; principal: number; gacha: number; unidades: number }[] = []
  for (let i = 0; i < n; i++) {
    const f = sumarDias(desde, i)
    const del = r.dias.filter((d) => d.fecha === f)
    const din = (s: Sede) => suma(del.filter((d) => d.sede === s), (d) => d.efectivo + d.nequi + d.llave + d.sin_desglose)
    out.push({ fecha: f, principal: din('principal'), gacha: din('gacha'), unidades: suma(del, (d) => d.unidades) })
  }
  return out
}

/** Unidades y dinero por sabor (incluye sabores inactivos como Mora mini), de mayor a menor */
export function porSabor(r: Reporte, filtro: FiltroSede) {
  const m = new Map<string, { unidades: number; dinero: number }>()
  for (const s of r.sabores) {
    if (!incluye(filtro, s.sede)) continue
    const x = m.get(s.flavor_id) ?? { unidades: 0, dinero: 0 }
    x.unidades += s.unidades; x.dinero += s.dinero; m.set(s.flavor_id, x)
  }
  return [...m.entries()].map(([id, v]) => ({ id, ...v })).filter((x) => x.unidades > 0 || x.dinero > 0).sort((a, b) => b.unidades - a.unidades)
}
