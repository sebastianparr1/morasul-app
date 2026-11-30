import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { uuid } from '../../lib/formato'
import { useEnLinea } from '../../lib/useEnLinea'
import { Hoja } from '../../components/Hoja'

interface Envio { id: string; reception_items: { flavor_id: string; quantity_sent: number }[] }

/** Cuando Gacha no confirma un envío pendiente, solo el admin puede cerrarlo de dos maneras. Las dos exigen motivo,
 *  guardan quién y cuándo y quedan en la Auditoría. Necesitan conexión. */
export default function AccionesAdmin({ envio, label, aviso }: { envio: Envio; label: (id: string) => string; aviso: (t: string) => void }) {
  const qc = useQueryClient()
  const enLinea = useEnLinea()
  const [modo, setModo] = useState<'confirmar' | 'devolver' | null>(null)
  const [recibido, setRecibido] = useState<Record<string, number>>({})
  const [motivo, setMotivo] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const accionId = useRef(uuid()) // el mismo UUID mientras la hoja siga abierta: reenviar no duplica
  const bloqueo = useRef(false)

  const enviado = (id: string) => envio.reception_items.find((i) => i.flavor_id === id)?.quantity_sent ?? 0
  const got = (id: string) => recibido[id] ?? enviado(id)
  const totalEnviado = envio.reception_items.reduce((a, i) => a + i.quantity_sent, 0)
  const totalRecibido = envio.reception_items.reduce((a, i) => a + got(i.flavor_id), 0)
  const sobra = envio.reception_items.reduce((a, i) => a + Math.max(0, i.quantity_sent - got(i.flavor_id)), 0)
  const extra = envio.reception_items.reduce((a, i) => a + Math.max(0, got(i.flavor_id) - i.quantity_sent), 0)
  const valido = motivo.trim() !== '' && enLinea && !trabajando

  function abrir(m: 'confirmar' | 'devolver') {
    accionId.current = uuid(); setRecibido({}); setMotivo(''); setError(null); setModo(m)
  }

  async function ejecutar() {
    if (!valido || !modo || bloqueo.current) return
    bloqueo.current = true
    setTrabajando(true); setError(null)
    const cuando = new Date().toISOString()
    try {
      const { error: e } = modo === 'confirmar'
        ? await supabase.rpc('confirmar_envio_por_gacha', {
          p_accion_id: accionId.current, p_reception_id: envio.id, p_cuando: cuando, p_motivo: motivo.trim(),
          p_items: envio.reception_items.map((i) => ({ flavor_id: i.flavor_id, quantity_received: got(i.flavor_id) })),
          p_detalle: envio.reception_items.filter((i) => got(i.flavor_id) !== i.quantity_sent).map((i) => `${label(i.flavor_id)}: enviados ${i.quantity_sent}, llegaron ${got(i.flavor_id)}`).join(' · ') || null,
        })
        : await supabase.rpc('devolver_envio', {
          p_accion_id: accionId.current, p_reception_id: envio.id, p_cuando: cuando, p_motivo: motivo.trim(),
          p_detalle: `${totalEnviado} helados volvieron a Principal: ${envio.reception_items.map((i) => `${i.quantity_sent} ${label(i.flavor_id)}`).join(' · ')}`,
        })
      if (e) { setError(/fetch|network|Load failed/i.test(e.message) ? 'No hubo conexión. No se hizo ningún cambio; intenta de nuevo.' : e.message); return }
      await Promise.all(['envios-pendientes', 'envios-hist', 'envio-acciones', 'stock', 'pedidos', 'alertas-db'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
      aviso(modo === 'confirmar' ? 'Envío confirmado por Gacha' : 'Envío devuelto a Principal')
      setModo(null)
    } catch {
      setError('No hubo conexión. No se hizo ningún cambio; intenta de nuevo.')
    } finally {
      bloqueo.current = false
      setTrabajando(false)
    }
  }

  return (
    <>
      <div className="mt-3.5 rounded-[14px] bg-bg px-3 py-2 text-[13px] font-extrabold text-ink2">Acciones del admin: si Gacha no puede confirmar</div>
      <div className="mt-2 flex gap-2.5">
        <button onClick={() => abrir('confirmar')} className="h-14 flex-1 rounded-[18px] bg-brand text-[15px] font-extrabold text-white">Confirmar por Gacha</button>
        <button onClick={() => abrir('devolver')} className="h-14 flex-1 rounded-[18px] border-2 border-err bg-white text-[15px] font-extrabold text-err">Devolver a Principal</button>
      </div>

      {modo && (
        <Hoja onClose={() => setModo(null)}>
          <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">{modo === 'confirmar' ? 'Confirmar por Gacha' : 'Devolver a Principal'}</h2>
          <div className="mt-1 text-[13px] font-bold text-ink2">
            {modo === 'confirmar'
              ? 'Indica cuántos llegaron de cada sabor. Si llegan menos, lo que sobra vuelve a Principal; si llegan más, el extra se descuenta de Principal.'
              : `Se cancela el envío (no se borra) y los ${totalEnviado} helados quedan otra vez en el stock disponible de Principal. Gacha no recibe nada.`}
          </div>

          <div className="mt-2 max-h-[240px] overflow-y-auto">
            {envio.reception_items.map((i) => (
              <div key={i.flavor_id} className="flex items-center gap-2.5 border-t border-line py-2">
                <div className="flex-1"><div className="text-sm font-extrabold">{label(i.flavor_id)}</div><div className="text-[13px] font-bold text-ink2">Se enviaron {i.quantity_sent}</div></div>
                {modo === 'confirmar' ? (
                  <>
                    <button aria-label="Menos" onClick={() => setRecibido((r) => ({ ...r, [i.flavor_id]: Math.max(0, got(i.flavor_id) - 1) }))} className="h-11 w-11 rounded-full bg-brand-soft text-xl font-extrabold text-brand">−</button>
                    <span className="min-w-[30px] text-center font-display text-[22px] font-semibold">{got(i.flavor_id)}</span>
                    <button aria-label="Más" onClick={() => setRecibido((r) => ({ ...r, [i.flavor_id]: got(i.flavor_id) + 1 }))} className="h-11 w-11 rounded-full bg-brand text-xl font-extrabold text-white">+</button>
                  </>
                ) : <span className="font-display text-xl font-semibold">{i.quantity_sent}</span>}
              </div>
            ))}
          </div>

          {modo === 'confirmar' && (
            <div className="mt-2 rounded-[14px] bg-brand-soft px-3 py-2.5 text-[13px] font-extrabold text-[#3A2D70]">
              Llegaron {totalRecibido} de {totalEnviado}.{sobra > 0 ? ` Vuelven a Principal: ${sobra}.` : ''}{extra > 0 ? ` Se descuentan de Principal: ${extra}.` : ''}{sobra === 0 && extra === 0 ? ' Llegó completo.' : ''}
            </div>
          )}

          <div className="mt-3 text-[13px] font-extrabold text-ink2">Motivo (obligatorio)</div>
          <input
            value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={200}
            placeholder={modo === 'confirmar' ? 'Ej: Gacha no tiene señal para confirmar' : 'Ej: Gacha ya no los necesita'}
            className="mt-1.5 box-border h-12 w-full rounded-[14px] border-2 border-lila px-3 text-[15px] font-bold outline-none"
          />
          {!enLinea && <div className="mt-2 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">Sin conexión. Esta acción del admin necesita señal.</div>}
          {error && <div className="mt-2 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold text-err-dark">{error}</div>}
          <div className="mt-3.5 flex gap-2.5">
            <button onClick={() => setModo(null)} className="h-14 flex-1 rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Volver</button>
            <button onClick={ejecutar} disabled={!valido} className={`h-14 flex-[2] rounded-[20px] text-[17px] font-extrabold text-white ${valido ? (modo === 'devolver' ? 'bg-err' : 'bg-brand') : 'bg-[#B8B2D0]'}`}>
              {trabajando ? 'Guardando…' : modo === 'confirmar' ? 'Confirmar envío' : 'Devolver a Principal'}
            </button>
          </div>
        </Hoja>
      )}
    </>
  )
}
