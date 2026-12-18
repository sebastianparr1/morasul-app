// Unir lotes del mismo sabor (admin y Producción). El servidor (unir_lotes) vuelve a validar todo: mismo sabor, solo activos, permisos.
// El destino conserva su número de lote; la fecha de fabricación pasa a la más antigua y el vencimiento se calcula desde ahí.
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { uuid } from '../lib/formato'
import { hoyBogota } from '../lib/fechas'
import { useEnLinea } from '../lib/useEnLinea'
import { esLoteNuevo, fechaLote, numeroLote, resultadoUnion, type Lote } from '../lib/lotes'
import { Cerrar, Hoja } from './Hoja'

interface Sab { id: string; label: string }

const corto = (l: Lote) => (esLoteNuevo(l.codigo) ? `L${numeroLote(l.codigo)}` : l.codigo)

export default function UnirLotes({ lotes, sabores, inicial, onClose, aviso }: {
  lotes: Lote[]; sabores: Sab[]; inicial?: { destino: string }; onClose: () => void; aviso: (t: string) => void
}) {
  const qc = useQueryClient()
  const enLinea = useEnLinea()
  const hoy = hoyBogota()
  const activos = lotes.filter((l) => l.estado === 'activo')
  const inicialLote = inicial ? activos.find((l) => l.id === inicial.destino) : undefined
  const [sabor, setSabor] = useState<string | null>(inicialLote?.flavor_id ?? null)
  const [destinoId, setDestinoId] = useState<string | null>(inicialLote?.id ?? null)
  const [origenes, setOrigenes] = useState<string[]>([])
  const [confirmando, setConfirmando] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Mismo UUID mientras la selección no cambie: si el envío se repite (toque doble, corte de señal) no se une dos veces.
  const intento = useRef<{ clave: string; id: string } | null>(null)
  const bloqueo = useRef(false)

  const conDos = sabores.filter((s) => activos.filter((l) => l.flavor_id === s.id).length >= 2)
  const delSabor = activos.filter((l) => l.flavor_id === sabor).sort((a, b) => (a.fecha_fabricacion < b.fecha_fabricacion ? 1 : -1))
  const destino = delSabor.find((l) => l.id === destinoId) ?? null
  const unidos = delSabor.filter((l) => origenes.includes(l.id) && l.id !== destinoId)
  const res = destino && unidos.length ? resultadoUnion(destino, [destino, ...unidos], destino.vida_util_meses) : null
  const puede = !!destino && unidos.length > 0 && enLinea && !trabajando

  const alternar = (id: string) => setOrigenes((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]))
  const elegirDestino = (id: string) => { setDestinoId(id); setOrigenes((o) => o.filter((x) => x !== id)) }

  async function unir() {
    if (!puede || !destino || bloqueo.current) return
    bloqueo.current = true
    setTrabajando(true); setError(null)
    const clave = `${destino.id}|${[...origenes].sort().join(',')}`
    if (intento.current?.clave !== clave) intento.current = { clave, id: uuid() }
    try {
      const { data, error: e } = await supabase.rpc('unir_lotes', { p_union_id: intento.current.id, p_destino: destino.id, p_origenes: unidos.map((l) => l.id) })
      if (e) {
        setError(/fetch|network|Load failed/i.test(e.message) ? 'No hubo conexión. No se unió nada; intenta de nuevo.' : e.message)
        return
      }
      const r = data as { codigo: string; cantidad: number }
      aviso(`Lotes unidos en ${r.codigo}: ${r.cantidad} unidades`)
      onClose()
      void Promise.all(['lotes', 'aportes', 'stock', 'alertas-db', 'proximo-lote'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    } catch {
      setError('No hubo conexión. No se unió nada; intenta de nuevo.')
    } finally {
      bloqueo.current = false
      setTrabajando(false)
    }
  }

  const radio = (on: boolean, cuadro = false) => (
    <span className={`flex h-6 w-6 flex-none items-center justify-center border-2 ${cuadro ? 'rounded-[7px]' : 'rounded-full'} ${on ? 'border-brand bg-brand' : 'border-[#B8B2D0] bg-white'}`}>
      {on && (cuadro ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg> : <span className="h-2 w-2 rounded-full bg-white" />)}
    </span>
  )

  return (
    <Hoja onClose={() => { if (!trabajando) onClose() }}>
      <div className="mt-3.5 flex items-center justify-between"><h2 className="m-0 font-display text-[22px] font-semibold">Unir lotes</h2><Cerrar onClose={onClose} /></div>

      {!confirmando && (
        <>
          <div className="mt-0.5 text-[13px] font-bold text-ink2">Junta lotes activos del mismo sabor en uno solo. El lote destino conserva su número; los demás desaparecen de la lista. El stock no cambia.</div>

          {!sabor && (
            <div className="mt-3">
              <div className="text-[13px] font-extrabold text-ink2">¿De qué sabor?</div>
              {conDos.length === 0 && <div className="mt-2 rounded-[14px] bg-bg px-3 py-3 text-[13px] font-bold text-ink2">Ningún sabor tiene dos o más lotes activos para unir.</div>}
              <div className="mt-2 flex flex-wrap gap-2">
                {conDos.map((s) => (
                  <button key={s.id} onClick={() => { setSabor(s.id); setDestinoId(null); setOrigenes([]) }} className="h-11 rounded-full bg-bg px-3.5 text-[13px] font-extrabold text-brand">
                    {s.label} · {activos.filter((l) => l.flavor_id === s.id).length} lotes
                  </button>
                ))}
              </div>
            </div>
          )}

          {sabor && (
            <>
              <div className="mt-3 flex items-center justify-between">
                <div className="text-[15px] font-extrabold">{sabores.find((s) => s.id === sabor)?.label}</div>
                {!inicial && <button onClick={() => { setSabor(null); setDestinoId(null); setOrigenes([]) }} className="h-11 rounded-full px-3 text-[13px] font-extrabold text-brand">Cambiar sabor</button>}
              </div>

              <div className="mt-1 text-[13px] font-extrabold text-ink2">1. Lote destino (el que se queda)</div>
              <div className="mt-1.5 max-h-[190px] overflow-y-auto rounded-card bg-white px-3 py-0.5">
                {delSabor.map((l) => (
                  <button key={l.id} onClick={() => elegirDestino(l.id)} aria-pressed={destinoId === l.id} className="flex min-h-[52px] w-full items-center gap-3 border-0 border-t border-line bg-transparent py-2 text-left first:border-t-0">
                    {radio(destinoId === l.id)}
                    <span className="min-w-0 flex-1"><span className="block text-[14px] font-extrabold">{l.codigo}</span><span className="block text-[13px] font-bold text-ink2">Hecho {fechaLote(l.fecha_fabricacion, hoy)}</span></span>
                    <span className="font-display text-lg font-semibold">{l.cantidad}</span>
                  </button>
                ))}
              </div>

              {destino && (
                <>
                  <div className="mt-3 text-[13px] font-extrabold text-ink2">2. Lotes que se unen a {corto(destino)}</div>
                  <div className="mt-1.5 max-h-[190px] overflow-y-auto rounded-card bg-white px-3 py-0.5">
                    {delSabor.filter((l) => l.id !== destino.id).map((l) => (
                      <button key={l.id} onClick={() => alternar(l.id)} aria-pressed={origenes.includes(l.id)} className="flex min-h-[52px] w-full items-center gap-3 border-0 border-t border-line bg-transparent py-2 text-left first:border-t-0">
                        {radio(origenes.includes(l.id), true)}
                        <span className="min-w-0 flex-1"><span className="block text-[14px] font-extrabold">{l.codigo}</span><span className="block text-[13px] font-bold text-ink2">Hecho {fechaLote(l.fecha_fabricacion, hoy)}</span></span>
                        <span className="font-display text-lg font-semibold">{l.cantidad}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          {res && destino && (
            <div className="mt-3 rounded-[16px] bg-brand-soft px-3.5 py-3 text-[14px] font-bold leading-[1.45] text-[#3A2D70]">
              Queda <b>{res.codigo}</b> con <b>{res.cantidad}</b> unidades.
              {res.fecha !== destino.fecha_fabricacion && <> La fabricación pasa al {fechaLote(res.fecha, hoy)} (la más antigua) y vence el {fechaLote(res.vence, hoy)}.</>}
            </div>
          )}
          {!enLinea && <div className="mt-2.5 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">Sin conexión: necesitas señal para unir lotes.</div>}
          <button onClick={() => { setError(null); setConfirmando(true) }} disabled={!puede} className={`mt-3.5 block h-14 w-full rounded-[20px] text-[17px] font-extrabold text-white ${puede ? 'bg-brand' : 'bg-[#B8B2D0]'}`}>Revisar y unir</button>
        </>
      )}

      {confirmando && destino && res && (
        <>
          <div className="mt-3 rounded-[18px] bg-brand-soft px-3.5 py-3 text-[15px] font-bold leading-[1.45] text-[#3A2D70]">
            Vas a unir {[destino, ...unidos].map((l) => `${corto(l)} (${l.cantidad})`).join(' y ')} en <b>{corto(destino)}</b>: <b>{res.cantidad} unidades</b>. El stock no cambia.
          </div>
          <div className="mt-2.5 text-[13px] font-bold leading-[1.45] text-ink2">
            Código resultante: <b className="text-ink">{res.codigo}</b>. Fabricación {fechaLote(res.fecha, hoy)} · vence {fechaLote(res.vence, hoy)}. Los lotes {unidos.map(corto).join(', ')} dejan de aparecer; queda anotado el historial de la unión. No se puede deshacer.
          </div>
          {error && <div role="alert" className="mt-2.5 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold leading-[1.4] text-err-dark">{error}</div>}
          <div className="mt-4 flex gap-2.5">
            <button onClick={() => setConfirmando(false)} disabled={trabajando} className="h-14 flex-1 rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Volver</button>
            <button onClick={unir} disabled={!puede} className={`h-14 flex-[2] rounded-[20px] text-[17px] font-extrabold text-white ${puede ? 'bg-brand' : 'bg-[#B8B2D0]'}`}>{trabajando ? 'Uniendo…' : 'Unir lotes'}</button>
          </div>
        </>
      )}
    </Hoja>
  )
}
