import { money } from '../lib/formato'
import { resumirAjustes, type AjustesPrecio } from '../lib/ajustes'
import type { FiltroSede } from '../lib/reporte'

/** Ventas brutas, descuentos y ventas netas, y cuántas ventas llevaron descuento o excepción de precio (migración 022). */
export default function BloqueAjustes({ datos, sede }: { datos: AjustesPrecio | undefined; sede: FiltroSede }) {
  if (!datos) return null // informes anteriores a la 022 no traen estos datos
  const a = resumirAjustes(datos, sede)
  const fila = (k: string, v: string, b?: boolean, color?: string) => (
    <div className={`flex justify-between gap-2 border-t border-line py-[10px] first:border-t-0 ${b ? 'text-base font-extrabold' : 'text-[15px] font-bold'}`} style={{ color }}><span className={b ? '' : 'text-ink2'}>{k}</span><span>{v}</span></div>
  )
  return (
    <div className="mt-2.5 rounded-card bg-white px-4 py-1">
      {fila('Ventas brutas (a precio de lista)', money(a.bruto))}
      {fila('Rebaja por precios especiales', a.excepciones === 0 ? '$0' : (a.excepciones > 0 ? '− ' : '+ ') + money(Math.abs(a.excepciones)), false, a.excepciones > 0 ? '#B23A1E' : undefined)}
      {fila('Descuentos', a.descuentos === 0 ? '$0' : '− ' + money(a.descuentos), false, a.descuentos > 0 ? '#B23A1E' : undefined)}
      {fila('Ventas netas (lo realmente cobrado)', money(a.neto), true)}
      {fila('Ventas con descuento', `${a.con_descuento} de ${a.ventas}`)}
      {fila('Ventas con precio especial', `${a.con_excepcion} de ${a.ventas}`)}
    </div>
  )
}
