// Pantallas del descuento y de la excepción de precio (dentro de la hoja "Cobrar"). Solo las ve el admin o Producción en Principal.
import { useState } from 'react'
import { money } from '../lib/formato'
import { MOTIVOS_DESCUENTO, MOTIVOS_EXCEPCION, descuentoEnPesos, type DescuentoElegido, type ExcepcionElegida, type TipoDescuento } from '../lib/ajustes'
import { Cerrar } from './Hoja'

const entrada = 'mt-2 box-border h-12 w-full rounded-[14px] border-2 border-lila px-3 text-[16px] font-bold outline-none'

/** Opciones rápidas + "Otro" con texto. Devuelve el motivo final ('' mientras falte). */
function MotivoSelector({ opciones, inicial, onChange }: { opciones: string[]; inicial?: string; onChange: (m: string) => void }) {
  const esRapido = !!inicial && opciones.includes(inicial)
  const [razon, setRazon] = useState<string | null>(inicial ? (esRapido ? inicial : 'Otro') : null)
  const [otro, setOtro] = useState(inicial && !esRapido ? inicial : '')
  const elegir = (r: string) => { setRazon(r); onChange(r === 'Otro' ? otro.trim() : r) }
  return (
    <div>
      <div className="mt-3 text-[13px] font-extrabold text-ink2">Motivo (obligatorio)</div>
      <div className="mt-2 flex flex-wrap gap-2">
        {opciones.map((m) => (
          <button key={m} type="button" onClick={() => elegir(m)} className={`h-11 rounded-full px-3.5 text-[13px] font-extrabold ${razon === m ? 'bg-brand text-white' : 'bg-bg text-brand'}`}>{m}</button>
        ))}
      </div>
      {razon === 'Otro' && (
        <input value={otro} maxLength={120} placeholder="Escribe el motivo" onChange={(e) => { setOtro(e.target.value); onChange(e.target.value.trim()) }} className={entrada} />
      )}
    </div>
  )
}

const soloNumeros = (s: string) => s.replace(/[^\d]/g, '').slice(0, 9)

export function VistaDescuento({ subtotal, actual, onAplicar, onQuitar, onVolver }: {
  subtotal: number; actual: DescuentoElegido | null
  onAplicar: (d: DescuentoElegido) => void; onQuitar: () => void; onVolver: () => void
}) {
  const [tipo, setTipo] = useState<TipoDescuento>(actual?.tipo ?? 'pesos')
  const [texto, setTexto] = useState(actual ? String(actual.valor) : '')
  const [motivo, setMotivo] = useState(actual?.motivo ?? '')
  const valor = Number(texto) || 0
  const pesos = descuentoEnPesos(subtotal, { tipo, valor })
  const exceso = tipo === 'pesos' ? valor > subtotal : valor > 100
  const valido = valor > 0 && !exceso && pesos > 0 && motivo.trim() !== ''
  return (
    <div>
      <div className="mt-3.5 flex items-center justify-between"><h2 className="m-0 font-display text-[22px] font-semibold">Aplicar descuento</h2><Cerrar onClose={onVolver} /></div>
      <div className="mt-0.5 text-[13px] font-bold text-ink2">Se descuenta del total de la venta. No puede pasar del total.</div>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        {([['pesos', 'En pesos ($)'], ['pct', 'En porcentaje (%)']] as const).map(([t, n]) => (
          <button key={t} type="button" onClick={() => { setTipo(t); setTexto('') }} className={`h-12 rounded-[16px] border-2 border-brand text-[15px] font-extrabold ${tipo === t ? 'bg-brand text-white' : 'bg-white text-brand'}`}>{n}</button>
        ))}
      </div>
      <input
        inputMode="numeric" value={texto} onChange={(e) => setTexto(soloNumeros(e.target.value))} aria-label={tipo === 'pct' ? 'Porcentaje de descuento' : 'Descuento en pesos'}
        placeholder={tipo === 'pct' ? 'Ej: 10' : 'Ej: 1000'} className={entrada}
      />
      {exceso && <div className="mt-1.5 text-[13px] font-extrabold text-err-dark">{tipo === 'pct' ? 'El máximo es 100 %.' : `El máximo es el total: ${money(subtotal)}.`}</div>}
      <div className="mt-3 rounded-[16px] bg-bg px-3.5 py-3">
        <div className="flex justify-between text-[15px] font-bold text-ink2"><span>Total antes</span><span>{money(subtotal)}</span></div>
        <div className="mt-1 flex justify-between text-[15px] font-bold text-ink2"><span>Descuento</span><span>− {money(valido ? pesos : 0)}{valido && tipo === 'pct' ? ` (${valor} %)` : ''}</span></div>
        <div className="mt-1.5 flex justify-between border-t border-line pt-1.5 font-display text-[22px] font-semibold text-brand"><span>Total después</span><span>{money(subtotal - (valido ? pesos : 0))}</span></div>
      </div>
      <MotivoSelector opciones={MOTIVOS_DESCUENTO} inicial={actual?.motivo} onChange={setMotivo} />
      <button
        disabled={!valido} onClick={() => onAplicar({ tipo, valor, motivo: motivo.trim() })}
        className={`mt-4 block h-14 w-full rounded-[20px] text-[17px] font-extrabold text-white ${valido ? 'bg-brand' : 'bg-[#B8B2D0]'}`}
      >Aplicar descuento</button>
      {actual && <button onClick={onQuitar} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-[#C0392B] bg-white text-base font-extrabold text-[#C0392B]">Quitar el descuento</button>}
      <button onClick={onVolver} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Volver</button>
    </div>
  )
}

export interface LineaExcepcion { id: string; label: string; qty: number; lista: number; actual: ExcepcionElegida | null }

export function VistaExcepcion({ lineas, onAplicar, onVolver }: {
  lineas: LineaExcepcion[]; onAplicar: (id: string, e: ExcepcionElegida | null) => void; onVolver: () => void
}) {
  const [sel, setSel] = useState<string | null>(null)
  const l = lineas.find((x) => x.id === sel) ?? null
  return (
    <div>
      <div className="mt-3.5 flex items-center justify-between"><h2 className="m-0 font-display text-[22px] font-semibold">Excepción de precio</h2><Cerrar onClose={onVolver} /></div>
      <div className="mt-0.5 text-[13px] font-bold text-ink2">Cambia el precio de un sabor solo para esta venta. El mínimo es $0.</div>
      <div className="mt-2">
        {lineas.map((x) => (
          <button key={x.id} type="button" onClick={() => setSel(x.id)} className={`flex min-h-[56px] w-full items-center justify-between gap-2 border-0 border-t border-line bg-transparent py-2 text-left ${sel === x.id ? 'font-extrabold text-brand' : ''}`}>
            <span className="min-w-0 flex-1 text-[15px] font-extrabold">{x.qty} × {x.label}</span>
            <span className="text-right text-[15px] font-bold">
              {x.actual
                ? <><span className="mr-1.5 text-ink2 line-through">{money(x.lista)}</span><span className="font-extrabold text-brand">{money(x.actual.precio)}</span></>
                : <span className="text-ink2">{money(x.lista)} c/u</span>}
            </span>
          </button>
        ))}
      </div>
      {l ? <EditorExcepcion key={l.id} linea={l} onAplicar={(e) => { onAplicar(l.id, e); setSel(null) }} onCancelar={() => setSel(null)} />
        : <div className="mt-2 text-[13px] font-bold text-ink2">Toca un sabor para cambiarle el precio.</div>}
      <button onClick={onVolver} className="mt-3 block h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Listo</button>
    </div>
  )
}

function EditorExcepcion({ linea, onAplicar, onCancelar }: { linea: LineaExcepcion; onAplicar: (e: ExcepcionElegida | null) => void; onCancelar: () => void }) {
  const [texto, setTexto] = useState(linea.actual ? String(linea.actual.precio) : '')
  const [motivo, setMotivo] = useState(linea.actual?.motivo ?? '')
  const precio = Number(texto)
  const hayPrecio = texto !== '' && Number.isFinite(precio)
  const distinto = hayPrecio && precio !== linea.lista
  const valido = distinto && motivo.trim() !== ''
  return (
    <div className="mt-2 rounded-[18px] bg-bg px-3.5 pb-3.5 pt-3">
      <div className="text-[15px] font-extrabold">{linea.label} · precio de lista {money(linea.lista)}</div>
      <input inputMode="numeric" value={texto} onChange={(e) => setTexto(soloNumeros(e.target.value))} aria-label="Precio nuevo por unidad" placeholder="Precio nuevo por unidad" className={entrada} />
      {hayPrecio && !distinto && <div className="mt-1.5 text-[13px] font-extrabold text-warn">Es el mismo precio de lista: no hace falta excepción.</div>}
      {distinto && <div className="mt-1.5 text-sm font-bold text-ink2"><span className="line-through">{money(linea.lista)}</span> → <span className="font-extrabold text-brand">{money(precio)}</span> c/u · {linea.qty} × = {money(precio * linea.qty)}</div>}
      <MotivoSelector opciones={MOTIVOS_EXCEPCION} inicial={linea.actual?.motivo} onChange={setMotivo} />
      <button
        disabled={!valido} onClick={() => onAplicar({ precio, motivo: motivo.trim() })}
        className={`mt-3.5 block h-14 w-full rounded-[20px] text-[17px] font-extrabold text-white ${valido ? 'bg-brand' : 'bg-[#B8B2D0]'}`}
      >Aplicar este precio</button>
      {linea.actual && <button onClick={() => onAplicar(null)} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-[#C0392B] bg-white text-base font-extrabold text-[#C0392B]">Volver al precio de lista</button>}
      <button onClick={onCancelar} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Cancelar</button>
    </div>
  )
}
