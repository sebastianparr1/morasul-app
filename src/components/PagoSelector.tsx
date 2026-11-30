import { money } from '../lib/formato'
import type { Pagos } from '../lib/cola'

export type Metodo = 'efectivo' | 'nequi' | 'llave' | 'dividido' | 'fiado'
export interface Pago { metodo: Metodo; split: number | null; segundo: 'nequi' | 'llave'; deudor: string }

export const PAGO_INICIAL: Pago = { metodo: 'efectivo', split: null, segundo: 'nequi', deudor: '' }

const PASO = 500
const mitad = (total: number) => Math.round(total / 2 / PASO) * PASO

/** Efectivo del pago dividido (por defecto la mitad redondeada a $500) */
export const splitDe = (p: Pago, total: number) => Math.min(total, Math.max(0, p.split ?? mitad(total)))

/** Convierte la elección en montos; siempre suman exactamente el total (lo exige registrar_orden) */
export function pagosDe(p: Pago, total: number): Pagos {
  if (p.metodo === 'fiado') return { efectivo: 0, nequi: 0, llave: 0 } // el dinero no cuenta hasta que paguen
  if (p.metodo === 'efectivo') return { efectivo: total, nequi: 0, llave: 0 }
  if (p.metodo === 'nequi') return { efectivo: 0, nequi: total, llave: 0 }
  if (p.metodo === 'llave') return { efectivo: 0, nequi: 0, llave: total }
  const ef = splitDe(p, total)
  const resto = total - ef
  return { efectivo: ef, nequi: p.segundo === 'nequi' ? resto : 0, llave: p.segundo === 'llave' ? resto : 0 }
}

export function textoPago(p: Pagos): string {
  const partes = [['Efectivo', p.efectivo], ['Nequi', p.nequi], ['Llave', p.llave]].filter(([, v]) => (v as number) > 0)
  if (partes.length <= 1) return partes[0] ? (partes[0][0] as string) : '—'
  return partes.map(([n, v]) => `${n} ${money(v as number)}`).join(' + ')
}

/** Desde montos guardados a la elección (para editar una venta). Combinaciones raras sin efectivo vuelven a Efectivo. */
export function pagoDesde(p: Pagos, total: number): Pago {
  const tipos = [p.efectivo > 0, p.nequi > 0, p.llave > 0].filter(Boolean).length
  if (tipos <= 1) return { ...PAGO_INICIAL, metodo: p.nequi > 0 ? 'nequi' : p.llave > 0 ? 'llave' : 'efectivo' }
  if (p.efectivo > 0 && p.nequi > 0 !== p.llave > 0) return { ...PAGO_INICIAL, metodo: 'dividido', split: Math.min(total, p.efectivo), segundo: p.nequi > 0 ? 'nequi' : 'llave' }
  return PAGO_INICIAL
}

const opcion = (activo: boolean) => (activo ? 'bg-brand text-white' : 'bg-white text-brand')

export default function PagoSelector({ total, valor, onChange, compacto, permitirFiado, deudores = [] }: {
  total: number; valor: Pago; onChange: (p: Pago) => void; compacto?: boolean; permitirFiado?: boolean; deudores?: string[]
}) {
  const ef = splitDe(valor, total)
  const set = (patch: Partial<Pago>) => onChange({ ...valor, ...patch })
  const altura = compacto ? 'h-12' : 'h-14'
  const botones: [Metodo, string][] = [['efectivo', 'Efectivo'], ['nequi', 'Nequi'], ['llave', 'Llave'], ['dividido', 'Dividido']]

  return (
    <div>
      <div className="grid grid-cols-2 gap-2.5">
        {botones.map(([m, t]) => (
          <button
            key={m} type="button" onClick={() => set({ metodo: m, split: m === 'dividido' ? null : valor.split })}
            className={`${altura} rounded-[18px] border-2 border-brand text-[15px] font-extrabold ${opcion(valor.metodo === m)}`}
          >{t}</button>
        ))}
      </div>
      {permitirFiado && (
        <button
          type="button" onClick={() => set({ metodo: 'fiado' })}
          className={`mt-2.5 h-[52px] w-full rounded-[18px] border-2 border-dashed border-[#B8860B] text-[15px] font-extrabold ${valor.metodo === 'fiado' ? 'bg-[#B8860B] text-white' : 'bg-white text-[#7A5A00]'}`}
        >Fiado (pagan después)</button>
      )}
      {valor.metodo === 'fiado' && (
        <div className="mt-3 rounded-[18px] bg-[#FFF1A0] px-3.5 py-3">
          <div className="text-sm font-extrabold text-[#5C4300]">¿Quién se lo lleva fiado?</div>
          <input
            value={valor.deudor} onChange={(e) => set({ deudor: e.target.value })} placeholder="Nombre de la persona" maxLength={60}
            className="mt-1.5 box-border h-12 w-full rounded-[14px] border-2 border-[#E0C94A] bg-white px-3 text-base font-bold text-ink outline-none"
          />
          {deudores.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {deudores.slice(0, 8).map((n) => (
                <button key={n} type="button" onClick={() => set({ deudor: n })} className="h-11 rounded-full bg-white px-3.5 text-sm font-extrabold text-[#5C4300]">{n}</button>
              ))}
            </div>
          )}
          <div className="mt-2 text-[13px] font-bold leading-[1.35] text-[#5C4300]">Los helados salen del stock, pero el dinero no se suma hasta que marques "Ya pagó" en Deudas.</div>
        </div>
      )}
      {valor.metodo === 'dividido' && (
        <div className="mt-3 rounded-[18px] bg-bg px-3.5 py-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold">Efectivo</span>
            <div className="flex items-center gap-2.5">
              <button type="button" aria-label="Menos efectivo" onClick={() => set({ split: Math.max(0, ef - PASO) })} className="h-11 w-11 rounded-full bg-white text-xl font-extrabold text-brand">−</button>
              <span className="min-w-[80px] text-center font-display text-xl font-semibold">{money(ef)}</span>
              <button type="button" aria-label="Más efectivo" onClick={() => set({ split: Math.min(total, ef + PASO) })} className="h-11 w-11 rounded-full bg-white text-xl font-extrabold text-brand">+</button>
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between">
            <div className="flex gap-1.5">
              {(['nequi', 'llave'] as const).map((s) => (
                <button key={s} type="button" onClick={() => set({ segundo: s })} className={`h-11 rounded-full px-4 text-[13px] font-extrabold ${opcion(valor.segundo === s)}`}>{s === 'nequi' ? 'Nequi' : 'Llave'}</button>
              ))}
            </div>
            <span className="font-display text-xl font-semibold">{money(total - ef)}</span>
          </div>
        </div>
      )}
    </div>
  )
}
