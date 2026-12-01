import { useState } from 'react'
import { useAuth } from '../../auth/AuthContext'
import { useEnviosPendientes, useSabores } from '../../lib/datos'
import { encolar, reintentar, useCola, type ItemConfirmacion } from '../../lib/cola'
import { faltantes, usePedidos } from '../../lib/envios'
import { fechaCorta, hace } from '../../lib/fechas'
import { uuid } from '../../lib/formato'
import { useEnLinea } from '../../lib/useEnLinea'
import { Hoja } from '../../components/Hoja'
import ErrorConsulta from '../../components/ErrorConsulta'
import { EstadoEnvio } from '../ventas/Vender'
import AccionesAdmin from './AccionesAdmin'

const MOTIVOS = ['Se derritió', 'Faltaron', 'Se dañaron', 'Llegaron más', 'Otro']

/** Gacha confirma lo recibido. Todo pasa por la cola con UUID: funciona sin señal y reenviar no duplica. */
export default function PorConfirmar({ aviso }: { aviso: (t: string) => void }) {
  const { perfil } = useAuth()
  const enLinea = useEnLinea()
  const { todos } = useSabores()
  const pendientes = useEnviosPendientes()
  const pedidos = usePedidos()
  const { items } = useCola()
  const [diferente, setDiferente] = useState<string | null>(null)
  const [recibido, setRecibido] = useState<Record<string, number>>({})
  const [motivo, setMotivo] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)

  const esAdmin = perfil?.rol === 'admin'
  const puedeConfirmar = perfil?.rol === 'seller'
  const yaConfirmados = new Set(items.filter((i) => i.tipo === 'confirmacion').map((i) => (i.tipo === 'confirmacion' ? i.receptionId : '')))
  const lista = (pendientes.data ?? []).filter((e) => !yaConfirmados.has(e.id))
  const label = (id: string) => todos.find((s) => s.id === id)?.label ?? 'Sabor'
  const envio = lista.find((e) => e.id === diferente) ?? null
  const itemHecho = items.find((i): i is ItemConfirmacion => i.id === hecho && i.tipo === 'confirmacion') ?? null

  async function confirmar(e: NonNullable<typeof envio>, recibidos: Record<string, number>, razon: string | null) {
    if (!perfil) return
    const id = uuid()
    await encolar({
      tipo: 'confirmacion', id, creado: Date.now(), estado: 'por_enviar', usuarioId: perfil.userId, usuario: perfil.nombre,
      receptionId: e.id, motivo: razon,
      lineas: e.reception_items.map((i) => ({ flavor_id: i.flavor_id, label: label(i.flavor_id), enviado: i.quantity_sent, recibido: recibidos[i.flavor_id] ?? i.quantity_sent })),
    })
    setHecho(id)
  }

  const diffs = envio ? envio.reception_items.some((i) => (recibido[i.flavor_id] ?? i.quantity_sent) !== i.quantity_sent) : false
  const puedeDiff = diffs && !!motivo

  return (
    <div>
      {pendientes.isPending && !pendientes.data && <div className="mt-3.5 h-32 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {pendientes.isError && !pendientes.data && <ErrorConsulta error={pendientes.error} que="los envíos por confirmar" onReintentar={() => void pendientes.refetch()} />}
      {pedidos.isError && !pedidos.data && pendientes.data && <ErrorConsulta error={pedidos.error} que="los pedidos enlazados a los envíos" onReintentar={() => void pedidos.refetch()} />}
      {pendientes.data && lista.length === 0 && (
        <div className="mt-3.5 rounded-card bg-ok-bg px-4 py-6 text-center text-[15px] font-extrabold text-[#2F5A12]">Todo confirmado. No hay envíos pendientes.</div>
      )}

      {lista.map((e) => {
        const total = e.reception_items.reduce((a, i) => a + i.quantity_sent, 0)
        const pedido = (pedidos.data ?? []).find((p) => p.reception_id === e.id)
        const falta = pedido ? faltantes(pedido.pedido_items, e.reception_items) : []
        return (
          <div key={e.id} className="mt-3.5 rounded-card border-2 border-[#F1C779] bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="font-display text-lg font-semibold">Envío del {fechaCorta(e.date)}</div>
              <span className="rounded-full bg-warn-bg px-2.5 py-[3px] text-[13px] font-extrabold text-warn">{hace(e.created_at).toLowerCase()}</span>
            </div>
            <div className="mt-2 text-sm font-bold leading-[1.4] text-ink2">{e.reception_items.map((i) => `${i.quantity_sent} ${label(i.flavor_id)}`).join(' · ')}</div>
            <div className="mt-2 font-display text-[22px] font-semibold">{total} helados</div>
            {falta.length > 0 && (
              <div className="mt-2.5 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">
                Salió menos de lo que pediste: {falta.map((f) => `${label(f.flavor_id)} (pediste ${f.pidio}, salen ${f.sale})`).join(' · ')}
              </div>
            )}
            {esAdmin ? (
              <AccionesAdmin envio={e} label={label} aviso={aviso} />
            ) : puedeConfirmar ? (
              <div className="mt-3.5 flex gap-2.5">
                <button onClick={() => confirmar(e, {}, null)} className="h-14 flex-1 rounded-[18px] bg-ok text-[15px] font-extrabold text-white">Llegó completo</button>
                <button onClick={() => { setDiferente(e.id); setRecibido({}); setMotivo(null) }} className="h-14 flex-1 rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Llegó diferente</button>
              </div>
            ) : (
              <div className="mt-3 rounded-[14px] bg-bg px-3 py-2.5 text-[13px] font-bold text-ink2">Gacha lo confirma cuando llegue.</div>
            )}
          </div>
        )
      })}

      {!enLinea && lista.length > 0 && puedeConfirmar && (
        <div className="mt-3 rounded-[18px] bg-brand-soft px-3.5 py-3 text-[13px] font-extrabold text-[#3A2D70]">Sin señal: puedes confirmar igual. Se guarda en el celular y se envía sola.</div>
      )}

      {envio && (
        <Hoja onClose={() => setDiferente(null)}>
          <h2 className="mb-0 mt-3.5 font-display text-[22px] font-semibold">¿Cuántos llegaron?</h2>
          <div className="mt-1.5 max-h-[220px] overflow-y-auto">
            {envio.reception_items.map((i) => {
              const got = recibido[i.flavor_id] ?? i.quantity_sent
              const cambiar = (d: number) => setRecibido((r) => ({ ...r, [i.flavor_id]: Math.max(0, (r[i.flavor_id] ?? i.quantity_sent) + d) }))
              return (
                <div key={i.flavor_id} className="flex items-center gap-2.5 border-t border-line py-2">
                  <div className="flex-1"><div className="text-sm font-extrabold">{label(i.flavor_id)}</div><div className="text-[13px] font-bold text-ink2">Se enviaron {i.quantity_sent}</div></div>
                  <button aria-label="Menos" onClick={() => cambiar(-1)} className="h-11 w-11 rounded-full bg-brand-soft text-xl font-extrabold text-brand">−</button>
                  <span className="min-w-[30px] text-center font-display text-[22px] font-semibold">{got}</span>
                  <button aria-label="Más" onClick={() => cambiar(1)} className="h-11 w-11 rounded-full bg-brand text-xl font-extrabold text-white">+</button>
                </div>
              )
            })}
          </div>
          <div className="mt-2.5 text-[13px] font-extrabold text-ink2">Motivo de la diferencia (obligatorio)</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {MOTIVOS.map((m) => (
              <button key={m} onClick={() => setMotivo(m)} className={`h-11 rounded-full px-3.5 text-[13px] font-extrabold ${motivo === m ? 'bg-brand text-white' : 'bg-brand-soft text-brand'}`}>{m}</button>
            ))}
          </div>
          <div className="mt-4 flex gap-2.5">
            <button onClick={() => setDiferente(null)} className="h-14 flex-1 rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Volver</button>
            <button
              onClick={async () => {
                if (!puedeDiff) return aviso(diffs ? 'Elige el motivo de la diferencia' : 'Cambia alguna cantidad o usa "Llegó completo"')
                await confirmar(envio, recibido, motivo)
                setDiferente(null)
              }}
              className={`h-14 flex-[2] rounded-[20px] text-[17px] font-extrabold text-white ${puedeDiff ? 'bg-brand' : 'bg-[#B8B2D0]'}`}
            >Confirmar recepción</button>
          </div>
        </Hoja>
      )}

      {itemHecho && (
        <Hoja onClose={() => setHecho(null)}>
          <div className="pt-4 text-center">
            <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
            </div>
            {(() => {
              const llegaron = itemHecho.lineas.reduce((a, l) => a + l.recibido, 0)
              const hubo = itemHecho.lineas.some((l) => l.recibido !== l.enviado)
              return (
                <>
                  <h2 className="mb-0 mt-3.5 font-display text-2xl font-semibold">{hubo ? 'Recepción confirmada con diferencia' : 'Recepción confirmada'}</h2>
                  <div className="mt-1.5 text-sm font-bold text-ink2">
                    {hubo ? `Llegaron ${llegaron} helados. Motivo: ${itemHecho.motivo?.toLowerCase()}. Se avisa al administrador.` : `${llegaron} helados sumados al stock de Gacha.`}
                  </div>
                </>
              )
            })()}
            <EstadoEnvio estado={itemHecho.estado} error={itemHecho.error} enLinea={enLinea} onReintentar={() => reintentar(itemHecho.id)} />
            <button onClick={() => setHecho(null)} className="mt-5 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Listo</button>
          </div>
        </Hoja>
      )}
    </div>
  )
}
