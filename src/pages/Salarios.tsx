import { useState } from 'react'
import { Link } from 'react-router-dom'
import { fechaBogota, fechaCorta, finDeMes, hoyBogota, horaBogota, inicioMes, nombreMes, sumarDias } from '../lib/fechas'
import { money } from '../lib/formato'
import { useSalarios } from '../lib/salarios'
import { useEnLinea } from '../lib/useEnLinea'
import Estado from '../components/Estado'
import Campana from '../components/Campana'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const moneyN = (n: number) => (n < 0 ? '−' : '') + money(Math.abs(n))
const num = (n: number) => n.toLocaleString('es-CO')

export default function Salarios() {
  const hoy = hoyBogota()
  const enLinea = useEnLinea()
  const mesActual = inicioMes(hoy)
  // Abre en el mes anterior al actual
  const [mes, setMes] = useState(inicioMes(sumarDias(mesActual, -1)))
  const q = useSalarios(mes)
  const d = q.data
  const anterior = () => setMes(inicioMes(sumarDias(mes, -1)))
  const siguiente = () => setMes(sumarDias(finDeMes(mes), 1))
  const hayAnterior = mes > '2026-10-01' // la producción se registra por lotes desde octubre de 2026
  const haySiguiente = mes < mesActual
  const flecha = 'flex h-12 w-12 flex-none items-center justify-center rounded-[16px] bg-brand-soft text-brand disabled:opacity-35'
  const ms = d ? new Date(d.calculado_en).getTime() : 0
  const actualizado = ms ? `${fechaCorta(fechaBogota(ms))}, ${horaBogota(ms)}` : ''
  const tarjeta = 'mt-3 rounded-card bg-white px-4 py-4'
  const fila = 'flex items-baseline justify-between gap-3 text-[15px] font-bold'

  return (
    <div className="pb-6">
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1"><div className="text-[13px] font-bold text-ink2">Solo administrador</div><h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Salarios</h1></div>
        <Estado />
        <Campana />
      </div>

      <div className="mt-4 flex items-center gap-2.5">
        <button onClick={anterior} disabled={!hayAnterior} aria-label="Mes anterior" className={flecha}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <div className="flex-1 text-center font-display text-[22px] font-semibold">{cap(nombreMes(mes))} {mes.slice(0, 4)}</div>
        <button onClick={siguiente} disabled={!haySiguiente} aria-label="Mes siguiente" className={flecha}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>

      {d?.en_curso && <div className="mt-3 rounded-[16px] bg-warn-bg px-3.5 py-3 text-[14px] font-extrabold leading-[1.4] text-warn">Mes en curso: las cifras todavía cambian.</div>}
      {!enLinea && d && <div className="mt-3 rounded-[16px] bg-bg px-3.5 py-3 text-[13px] font-extrabold leading-[1.4] text-ink2">Sin conexión: se muestra la última cifra guardada{actualizado ? ` (actualizada ${actualizado})` : ''}. No se puede cambiar nada.</div>}
      {!enLinea && !d && <div className="mt-3 rounded-card bg-warn-bg px-4 py-5 text-center text-[15px] font-extrabold text-warn">Sin conexión y sin cifra guardada de este mes. Necesitas señal.</div>}
      {enLinea && q.isPending && <div className="mt-3 h-72 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {q.isError && !d && enLinea && <div role="alert" className="mt-3 rounded-[18px] bg-err-bg px-3.5 py-3 text-sm font-extrabold text-err-dark">No se pudieron calcular los salarios: {(q.error as Error).message}</div>}

      {d && (
        <>
          <div className={tarjeta}>
            <div className="text-[13px] font-extrabold text-ink2">Salario producción</div>
            <div className="mt-0.5 font-display text-[34px] font-semibold leading-[1.1]">{money(d.produccion.salario)}</div>
            <div className="mt-1.5 text-[14px] font-bold text-ink2">{num(d.produccion.helados)} helados × {money(d.produccion.valor_por_helado)} · {d.produccion.lotes} {d.produccion.lotes === 1 ? 'lote' : 'lotes'}</div>
            <div className="mt-1 text-[13px] font-bold text-ink2">Cuenta los helados producidos en el mes, incluidos los de lotes retirados.</div>
          </div>

          <div className={tarjeta}>
            <div className="text-[13px] font-extrabold text-ink2">Salario admin</div>
            <div className="mt-0.5 font-display text-[34px] font-semibold leading-[1.1]">{money(d.admin.salario)}</div>
            <div className="mt-1.5 text-[14px] font-bold text-ink2">{d.admin.porcentaje} % de lo recaudado ({money(d.recaudado.total)})</div>
            <div className="mt-3 border-t border-line pt-2.5">
              <div className="text-[13px] font-extrabold text-ink2">Recaudado por sede</div>
              {(['principal', 'gacha'] as const).map((s) => (
                <div key={s} className="mt-2">
                  <div className={fila}><span>{s === 'principal' ? 'Principal' : 'Gacha'}</span><span>{money(d.recaudado.sedes[s].total)}</span></div>
                  <div className="text-[13px] font-bold text-ink2">Ventas {money(d.recaudado.sedes[s].ventas)} + fiado cobrado {money(d.recaudado.sedes[s].deudas_cobradas)}</div>
                </div>
              ))}
              <div className="mt-2 text-[13px] font-bold leading-[1.4] text-ink2">El fiado cuenta el día que se paga; los descuentos y excepciones, por lo realmente cobrado.</div>
            </div>
          </div>

          <div className="mt-3 rounded-card bg-brand-soft px-4 py-4">
            <div className="text-[13px] font-extrabold text-[#3A2D70]">Lo que queda en Morasul</div>
            <div className="mt-2 space-y-1.5 text-[15px] font-bold text-[#3A2D70]">
              <div className={fila}><span>Recaudado del mes</span><span>{money(d.recaudado.total)}</span></div>
              <div className={fila}><span>− Salario producción</span><span>{moneyN(-d.produccion.salario)}</span></div>
              <div className={fila}><span>− Salario admin</span><span>{moneyN(-d.admin.salario)}</span></div>
              <div className={fila}><span>− Gastos del mes ({d.gastos.cantidad})</span><span>{moneyN(-d.gastos.total)}</span></div>
            </div>
            <Link to={`/gastos?mes=${mes}`} className="mt-1.5 flex min-h-[44px] items-center text-[14px] font-extrabold text-brand underline">Ver el detalle de gastos de {nombreMes(mes)}</Link>
            {d.gastos.sin_registro && <div className="text-[13px] font-bold leading-[1.4] text-[#3A2D70]">Sin registro de gastos en este mes: son anteriores a la nueva etapa, no es que no hubo gastos.</div>}
            {d.gastos.parcial && d.gastos.desde && <div className="text-[13px] font-bold leading-[1.4] text-[#3A2D70]">Los gastos se registran desde el {fechaCorta(d.gastos.desde)}: antes no hay registro.</div>}
            <div className="mt-2 flex items-baseline justify-between gap-3 border-t-2 border-[#3A2D70]/25 pt-2.5">
              <span className="text-[15px] font-extrabold text-[#3A2D70]">= Queda en Morasul</span>
              <span className={`font-display text-[34px] font-semibold leading-[1.1] ${d.queda_morasul < 0 ? 'text-err' : 'text-[#3A2D70]'}`}>{moneyN(d.queda_morasul)}</span>
            </div>
          </div>

          {actualizado && <div className="mt-3 px-1 text-[13px] font-bold text-ink2">Actualizado {actualizado}</div>}
        </>
      )}
    </div>
  )
}
