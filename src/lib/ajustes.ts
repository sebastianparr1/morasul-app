// Descuento sobre el total y excepción de precio (migración 022). Esta pantalla solo ayuda: el servidor (registrar_venta,
// registrar_fiado, corregir_venta) vuelve a validar permisos, motivo y montos, y rechaza lo que no cumpla.
import type { Rol, Sede } from './permisos'

/** Solo el admin y Producción (en ventas de Principal). Gacha y el Observador no ven estos botones y el servidor los rechaza. */
export const puedeAjustar = (rol: Rol | undefined, sede: Sede) => rol === 'admin' || (rol === 'production' && sede === 'principal')

export const MOTIVOS_DESCUENTO = ['Cliente frecuente', 'Cumpleaños', 'Compra grande', 'Cortesía', 'Helado con defecto', 'Otro']
export const MOTIVOS_EXCEPCION = ['Cliente frecuente', 'Promoción', 'Compra grande', 'Cortesía', 'Precio mal puesto', 'Otro']

export type TipoDescuento = 'pesos' | 'pct'
export interface DescuentoElegido { tipo: TipoDescuento; valor: number; motivo: string }
export interface ExcepcionElegida { precio: number; motivo: string }

/** Lo que viaja al servidor. `descuento` ya va en pesos enteros; si se eligió % también va el porcentaje. `quitar` solo al corregir. */
export type AjustesEnvio = { descuento: number; pct: number | null; motivo: string } | { quitar: true }

/** Descuento en pesos enteros, nunca mayor que el subtotal. Mismo redondeo que el servidor (round, en pesos). */
export function descuentoEnPesos(subtotal: number, d: Pick<DescuentoElegido, 'tipo' | 'valor'> | null): number {
  if (!d || !(d.valor > 0) || !(subtotal > 0)) return 0
  const v = d.tipo === 'pct' ? Math.round((subtotal * Math.min(100, d.valor)) / 100) : Math.round(d.valor)
  return Math.min(subtotal, Math.max(0, v))
}

/** Lo que se muestra de un descuento ya guardado: "−$650 (10 %)" */
export const textoDescuento = (valor: number, pct: number | null, money: (n: number) => string) => `− ${money(valor)}${pct ? ` (${pct} %)` : ''}`

/** Lo que traen Informes y Métricas (reporte_periodo.ajustes_precio). Las ventas anteriores a la 022 cuentan como "sin descuento". */
export interface AjusteFila { ventas: number; bruto: number; excepciones: number; descuentos: number; neto: number; con_descuento: number; con_excepcion: number }
export interface AjustesPrecio { sedes: (AjusteFila & { sede: Sede })[]; dias: (AjusteFila & { sede: Sede; fecha: string })[] }

export function resumirAjustes(a: AjustesPrecio | undefined, filtro: 'A' | Sede): AjusteFila {
  const z: AjusteFila = { ventas: 0, bruto: 0, excepciones: 0, descuentos: 0, neto: 0, con_descuento: 0, con_excepcion: 0 }
  for (const s of a?.sedes ?? []) {
    if (filtro !== 'A' && s.sede !== filtro) continue
    z.ventas += Number(s.ventas); z.bruto += Number(s.bruto); z.excepciones += Number(s.excepciones); z.descuentos += Number(s.descuentos)
    z.neto += Number(s.neto); z.con_descuento += Number(s.con_descuento); z.con_excepcion += Number(s.con_excepcion)
  }
  return z
}
