import { useSabores } from '../../lib/datos'
import { reintentar, useCola } from '../../lib/cola'
import { useAuth } from '../../auth/AuthContext'
import { useAccionesEnvio, useEnviosHist, usePerfiles } from '../../lib/envios'
import { fechaCorta, fechaBogota } from '../../lib/fechas'
import ErrorConsulta from '../../components/ErrorConsulta'

export default function HistorialEnvios() {
  const { todos } = useSabores()
  const hist = useEnviosHist()
  const { perfil } = useAuth()
  const acciones = useAccionesEnvio(perfil?.rol === 'admin')
  const perfiles = usePerfiles()
  const { items } = useCola()
  const label = (id: string) => todos.find((s) => s.id === id)?.label ?? 'Sabor'
  // Confirmaciones hechas en este celular que el servidor todavía no tiene
  const locales = items.flatMap((i) => (i.tipo === 'confirmacion' && i.estado !== 'enviada' ? [i] : []))

  return (
    <div>
      {hist.isPending && !hist.data && <div className="mt-3.5 h-32 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {hist.isError && !hist.data && <ErrorConsulta error={hist.error} que="el historial de envíos" onReintentar={() => void hist.refetch()} className="mt-3.5" />}

      {locales.map((i) => {
        const llegaron = i.lineas.reduce((a, l) => a + l.recibido, 0)
        const hubo = i.lineas.some((l) => l.recibido !== l.enviado)
        return (
          <div key={i.id} className="mt-3.5 rounded-card bg-white px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-display text-[17px] font-semibold">Confirmado hoy</div>
              {i.estado === 'error'
                ? <span className="rounded-full bg-err-bg px-2.5 py-[3px] text-[13px] font-extrabold text-err-dark">No se pudo enviar</span>
                : <span className="rounded-full bg-warn-bg px-2.5 py-[3px] text-[13px] font-extrabold text-warn">Por enviar</span>}
            </div>
            <div className="mt-1.5 text-[13px] font-bold leading-[1.4] text-ink2">{i.lineas.map((l) => (l.recibido === l.enviado ? `${l.recibido} ${l.label}` : `${l.label}: llegaron ${l.recibido} de ${l.enviado}`)).join(' · ')}</div>
            <div className="mt-1.5 text-[13px] font-extrabold">{llegaron} helados{hubo ? ` · ${i.motivo?.toLowerCase()}` : ''}</div>
            {i.estado === 'error' && (
              <div className="mt-2 text-[13px] font-bold text-err-dark">{i.error} <button onClick={() => reintentar(i.id)} className="ml-1 h-11 rounded-full bg-brand px-4 text-[13px] font-extrabold text-white">Reintentar</button></div>
            )}
          </div>
        )
      })}

      {(hist.data ?? []).map((e) => {
        const devuelto = e.status === 'devuelta'
        const accion = acciones.data?.[e.id]
        const porAdmin = accion?.tipo === 'confirmado_por_admin'
        const quien = accion ? (perfiles.data?.[accion.por] ?? 'el admin') : 'el admin'
        const hubo = e.status === 'editada'
        const llegaron = e.reception_items.reduce((a, i) => a + (i.quantity_received ?? i.quantity_sent), 0)
        return (
          <div key={e.id} className="mt-3.5 rounded-card bg-white px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-display text-[17px] font-semibold">{fechaCorta(e.date)}</div>
              <span className={`rounded-full px-2.5 py-[3px] text-[13px] font-extrabold ${devuelto ? 'bg-[#ECE9F5] text-ink2' : hubo ? 'bg-warn-bg text-warn' : 'bg-ok-bg text-[#2F5A12]'}`}>{devuelto ? 'Devuelto a Principal' : hubo ? 'Con diferencia' : 'Confirmada'}</span>
            </div>
            <div className="mt-1.5 text-[13px] font-bold leading-[1.4] text-ink2">
              {devuelto ? e.reception_items.map((i) => `${i.quantity_sent} ${label(i.flavor_id)}`).join(' · ') : e.reception_items.map((i) => {
                const rec = i.quantity_received ?? i.quantity_sent
                return rec === i.quantity_sent ? `${rec} ${label(i.flavor_id)}` : `${label(i.flavor_id)}: llegaron ${rec} de ${i.quantity_sent}`
              }).join(' · ')}
            </div>
            <div className="mt-1.5 text-[13px] font-extrabold">
              {devuelto ? `${e.reception_items.reduce((a, i) => a + i.quantity_sent, 0)} helados volvieron a Principal${e.edit_reason ? ` · ${e.edit_reason.toLowerCase()}` : ''}` : <>{llegaron} helados · {e.confirmed_at ? `confirmado ${fechaCorta(fechaBogota(new Date(e.confirmed_at).getTime()))}` : 'confirmado'}{(hubo || porAdmin) && e.edit_reason ? ` · ${e.edit_reason.toLowerCase()}` : ''}</>}
            </div>
            {accion && (
              <div className="mt-2 rounded-[14px] bg-brand-soft px-3 py-2 text-[13px] font-bold text-[#3A2D70]">
                {porAdmin ? 'Confirmado por el admin en nombre de Gacha' : 'Devuelto a Principal por el admin'} · {quien} · {fechaCorta(fechaBogota(new Date(accion.cuando).getTime()))}. Motivo: {accion.motivo}
              </div>
            )}
          </div>
        )
      })}

      {hist.data && hist.data.length === 0 && locales.length === 0 && (
        <div className="mt-3.5 rounded-card bg-white px-5 py-8 text-center">
          <div className="font-display text-[22px] font-semibold">Aún no hay envíos</div>
          <div className="mt-1 text-[15px] font-bold text-ink2">Cuando se confirme el primero, aparecerá aquí.</div>
        </div>
      )}
    </div>
  )
}
