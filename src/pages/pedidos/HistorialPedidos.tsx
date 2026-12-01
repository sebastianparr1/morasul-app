import { useSabores } from '../../lib/datos'
import { reintentar, useCola } from '../../lib/cola'
import { usePedidos, type PedidoFila } from '../../lib/envios'
import { diaCorto, fechaBogota } from '../../lib/fechas'
import ErrorConsulta from '../../components/ErrorConsulta'

const corto = (label: string) => label.replace(' con bocadillo', '')

function estado(p: PedidoFila): { texto: string; bg: string; fg: string; extra?: string } {
  if (p.estado === 'pedido') return { texto: 'Pendiente', bg: '#FDE0DD', fg: '#8C1D18' }
  if (p.estado === 'cancelado') return { texto: 'Cancelado', bg: '#ECE9F5', fg: '#5B5280' }
  const r = p.receptions
  if (r?.status === 'devuelta') return { texto: 'Devuelto a Principal', bg: '#ECE9F5', fg: '#5B5280' }
  if (!r || r.status === 'pendiente') return { texto: 'En camino', bg: '#E8E4F6', fg: '#4A388E' }
  if (r.status === 'editada') return { texto: 'Recibido con diferencia', bg: '#FFF1D6', fg: '#7A4A00' }
  return { texto: 'Recibido', bg: '#DDF0C2', fg: '#2F5A12' }
}

export default function HistorialPedidos() {
  const { todos } = useSabores()
  const pedidos = usePedidos()
  const { items } = useCola()
  const label = (id: string) => { const s = todos.find((x) => x.id === id); return corto(s ? `${s.label}${s.activo ? '' : ' (inactivo)'}` : 'Sabor') }
  const locales = items.flatMap((i) => (i.tipo === 'pedido' && i.estado !== 'enviada' ? [i] : []))

  return (
    <div>
      {pedidos.isPending && !pedidos.data && <div className="mt-3.5 h-32 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {pedidos.isError && !pedidos.data && <ErrorConsulta error={pedidos.error} que="el historial de pedidos" onReintentar={() => void pedidos.refetch()} className="mt-3.5" />}

      <div className="mt-3.5 rounded-card bg-white px-3.5 py-1">
        {locales.map((i) => (
          <div key={i.id} className="border-t border-line py-3 first:border-t-0">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[15px] font-extrabold">{diaCorto(fechaBogota(i.creado))}</div>
              {i.estado === 'error'
                ? <span className="rounded-full bg-err-bg px-2.5 py-1 text-[13px] font-extrabold text-err-dark">No se pudo enviar</span>
                : <span className="rounded-full bg-warn-bg px-2.5 py-1 text-[13px] font-extrabold text-warn">Por enviar</span>}
            </div>
            <div className="mt-0.5 text-[13px] font-bold text-ink2">{i.lineas.reduce((a, l) => a + l.cantidad, 0)} helados · {i.lineas.map((l) => `${corto(l.label)} ${l.cantidad}`).join(', ')}</div>
            {i.estado === 'error' && <div className="mt-1 text-[13px] font-bold text-err-dark">{i.error} <button onClick={() => reintentar(i.id)} className="ml-1 h-11 rounded-full bg-brand px-4 text-[13px] font-extrabold text-white">Reintentar</button></div>}
          </div>
        ))}

        {(pedidos.data ?? []).map((p) => {
          const e = estado(p)
          const total = p.pedido_items.reduce((a, i) => a + i.cantidad, 0)
          const dif = p.receptions?.status === 'editada'
            ? p.receptions.reception_items.filter((i) => i.quantity_received !== null && i.quantity_received !== i.quantity_sent)
                .map((i) => (i.quantity_received! < i.quantity_sent ? `Llegó ${i.quantity_sent - i.quantity_received!} menos de ${label(i.flavor_id)}` : `Llegó ${i.quantity_received! - i.quantity_sent} más de ${label(i.flavor_id)}`)).join(', ')
            : ''
          return (
            <div key={p.id} className="border-t border-line py-3 first:border-t-0">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[15px] font-extrabold">{diaCorto(fechaBogota(new Date(p.creado_en).getTime()))}</div>
                <span className="rounded-full px-2.5 py-1 text-[13px] font-extrabold" style={{ background: e.bg, color: e.fg }}>{e.texto}</span>
              </div>
              <div className="mt-0.5 text-[13px] font-bold text-ink2">{total} helados · {p.nota ? `${p.nota} · ` : ''}{dif || p.pedido_items.map((i) => `${label(i.flavor_id)} ${i.cantidad}`).join(', ')}</div>
            </div>
          )
        })}
        {pedidos.data && pedidos.data.length === 0 && locales.length === 0 && <div className="py-6 text-center text-sm font-bold text-ink2">Aún no hay pedidos.</div>}
      </div>
    </div>
  )
}
