import { useMemo, useState } from 'react'
import { useSabores } from '../lib/datos'
import { categoria } from '../lib/gastos'
import { quincena } from '../lib/gastos'
import { diasEntre, fechaCorta, finDeMes, hoyBogota, inicioMes, nombreMes, sumarDias } from '../lib/fechas'
import { money } from '../lib/formato'
import { porSabor, resumir, serieDiaria, useReporte, type FiltroSede, type Reporte } from '../lib/reporte'
import { etiquetasSabores } from '../lib/sabores'
import { useEnLinea } from '../lib/useEnLinea'
import Estado from '../components/Estado'
import Campana from '../components/Campana'
import BloqueAjustes from '../components/BloqueAjustes'

type Per = 'Q' | 'M' | 'P' | 'C'
const moneyN = (n: number) => (n < 0 ? '−' : '') + money(Math.abs(n))
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const pct = (v: number, total: number) => (total ? Math.round((v / total) * 100) : 0)

function rango(per: Per, hoy: string, desdeC: string, hastaC: string) {
  const mes = inicioMes(hoy)
  const mesPrev = inicioMes(sumarDias(mes, -1))
  if (per === 'Q') {
    const q = quincena(hoy)
    const prev = q.desde.endsWith('-01') ? { desde: inicioMes(sumarDias(mes, -1)), hasta: '' } : { desde: mes, hasta: '' }
    prev.desde = q.desde.endsWith('-01') ? `${inicioMes(sumarDias(mes, -1)).slice(0, 8)}16` : mes
    prev.hasta = q.desde.endsWith('-01') ? finDeMes(mesPrev) : `${mes.slice(0, 8)}15`
    return { desde: q.desde, hasta: q.hasta, titulo: q.titulo, prev, textoPrev: 'Quincena anterior' }
  }
  if (per === 'M') return { desde: mes, hasta: finDeMes(mes), titulo: `${cap(nombreMes(mes))} (hasta el ${Number(hoy.slice(8))})`, prev: { desde: mesPrev, hasta: finDeMes(mesPrev) }, textoPrev: `${cap(nombreMes(mesPrev))} completo` }
  if (per === 'P') { const ant = inicioMes(sumarDias(mesPrev, -1)); return { desde: mesPrev, hasta: finDeMes(mesPrev), titulo: `${cap(nombreMes(mesPrev))} ${mesPrev.slice(0, 4)}`, prev: { desde: ant, hasta: finDeMes(ant) }, textoPrev: `${cap(nombreMes(ant))} completo` } }
  let d = desdeC, h = hastaC
  if (d > h) [d, h] = [h, d]
  const n = diasEntre(d, h)
  return { desde: d, hasta: h, titulo: d === h ? fechaCorta(d) : `${fechaCorta(d)} – ${fechaCorta(h)}`, prev: { desde: sumarDias(d, -n), hasta: sumarDias(d, -1) }, textoPrev: 'Período anterior' }
}

export default function Metricas() {
  const hoy = hoyBogota()
  const enLinea = useEnLinea()
  const { todos } = useSabores()
  const [per, setPer] = useState<Per>('M')
  const [sede, setSede] = useState<FiltroSede>('A')
  const [desdeC, setDesdeC] = useState(sumarDias(hoy, -6))
  const [hastaC, setHastaC] = useState(hoy)

  const p = useMemo(() => rango(per, hoy, desdeC, hastaC), [per, hoy, desdeC, hastaC])
  const rep = useReporte(p.desde, p.hasta)
  const prev = useReporte(p.prev.desde, p.prev.hasta)
  const r: Reporte | undefined = rep.data
  const s = useMemo(() => (r ? resumir(r, sede) : null), [r, sede])
  const serie = useMemo(() => (r ? serieDiaria(r) : []), [r])
  const sabores = useMemo(() => (r ? porSabor(r, sede) : []), [r, sede])
  const lab = useMemo(() => (r ? etiquetasSabores(r.sabores_info) : {}), [r])
  const prevDinero = prev.data ? resumir(prev.data, sede).dinero : null

  const mes = inicioMes(hoy), mesPrev = inicioMes(sumarDias(mes, -1))
  const seg = (a: boolean) => `h-[42px] rounded-[14px] text-[13px] font-extrabold ${a ? 'bg-brand text-white' : 'bg-transparent text-brand'}`
  const segS = (a: boolean) => `h-10 flex-1 rounded-xl text-[13px] font-extrabold ${a ? 'bg-brand text-white' : 'bg-transparent text-brand'}`
  const sinGastos = !!r?.gastos_registro.sin_registro
  const desdeGastos = r?.gastos_registro.desde
  const notaGastos = sinGastos
    ? `Sin registro de gastos en estas fechas: son anteriores a la nueva etapa${desdeGastos ? ` (los gastos se registran desde el ${fechaCorta(desdeGastos)})` : ''}. No se muestra $0 porque no es que no hubo gastos, es que no se registraban.`
    : r?.gastos_registro.parcial ? `Los gastos se registran desde el ${fechaCorta(desdeGastos!)}: antes de esa fecha no hay registro, así que los totales de gastos solo incluyen desde ahí.` : null

  const compare = prevDinero === null ? 'Calculando comparación…' : prevDinero > 0 && s
    ? `${p.textoPrev}: ${money(prevDinero)} (${s.dinero >= prevDinero ? '+' : '−'}${Math.round(Math.abs(s.dinero - prevDinero) / prevDinero * 100)}%)` : `${p.textoPrev}: sin ventas`

  const max = Math.max(1, ...serie.map((d) => (sede === 'A' ? d.principal + d.gacha : sede === 'principal' ? d.principal : d.gacha)))
  const H = 116
  const valorDia = (d: (typeof serie)[number]) => (sede === 'A' ? d.principal + d.gacha : sede === 'principal' ? d.principal : d.gacha)
  const mejor = serie.reduce((a, d) => (d.fecha <= hoy && valorDia(d) > valorDia(a) ? d : a), serie[0])
  const heroNombre = sede === 'A' ? 'Recibieron las dos sedes' : sede === 'principal' ? 'Recibió Principal' : 'Recibió Gacha'
  const porCat = useMemo(() => {
    const m = new Map<string, number>()
    for (const g of s?.gastos ?? []) m.set(g.categoria, (m.get(g.categoria) ?? 0) + g.monto)
    return [...m.entries()].map(([id, t]) => ({ id, t })).sort((a, b) => b.t - a.t)
  }, [s])
  const topU = Math.max(1, ...sabores.map((x) => x.unidades))

  return (
    <div className="pb-6">
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1"><div className="text-[13px] font-bold text-ink2">Cómo va el negocio</div><h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Métricas</h1></div>
        <Estado />
        <Campana />
      </div>

      <div className="mt-4 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">
        <button onClick={() => setPer('Q')} className={`flex-[1.1] ${seg(per === 'Q')}`}>Quincena</button>
        <button onClick={() => setPer('M')} className={`flex-[1.2] ${seg(per === 'M')}`}>{cap(nombreMes(mes))}</button>
        <button onClick={() => setPer('P')} className={`flex-1 ${seg(per === 'P')}`}>{cap(nombreMes(mesPrev))}</button>
        <button onClick={() => setPer('C')} className={`flex-1 ${seg(per === 'C')}`}>Fechas</button>
      </div>

      {per === 'C' && (
        <div className="mt-2.5 rounded-[20px] bg-white px-3.5 py-3">
          <div className="flex gap-2.5">
            {([['Desde', desdeC, setDesdeC], ['Hasta', hastaC, setHastaC]] as const).map(([t, v, set]) => (
              <div key={t} className="flex-1"><div className="text-[13px] font-extrabold text-ink2">{t}</div>
                <input type="date" value={v} max={hoy} onChange={(e) => e.target.value && set(e.target.value)} className="mt-1 box-border h-[46px] w-full rounded-xl border-2 border-lila bg-white px-2.5 text-[15px] font-bold text-ink" /></div>
            ))}
          </div>
          <div className="mt-2.5 flex gap-2">
            {([['Hoy', hoy, hoy], ['Ayer', sumarDias(hoy, -1), sumarDias(hoy, -1)], ['Últimos 7 días', sumarDias(hoy, -6), hoy]] as const).map(([t, a, b]) => (
              <button key={t} onClick={() => { setDesdeC(a); setHastaC(b) }} className="h-11 rounded-full bg-brand-soft px-3.5 text-[13px] font-extrabold text-brand">{t}</button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-2.5 flex gap-1.5 rounded-2xl bg-[#D8DCE8] p-1">
        <button onClick={() => setSede('A')} className={segS(sede === 'A')}>Ambas sedes</button>
        <button onClick={() => setSede('principal')} className={segS(sede === 'principal')}>Principal</button>
        <button onClick={() => setSede('gacha')} className={segS(sede === 'gacha')}>Gacha</button>
      </div>

      {!enLinea && !r && <div className="mt-3 rounded-card bg-warn-bg px-4 py-5 text-center text-[15px] font-extrabold text-warn">Sin conexión. Las métricas necesitan señal.</div>}
      {enLinea && rep.isPending && <div className="mt-3 h-64 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {rep.isError && <div className="mt-3 rounded-[18px] bg-err-bg px-3.5 py-3 text-sm font-extrabold text-err-dark">No se pudieron calcular las métricas: {(rep.error as Error).message}</div>}

      {r && s && (
        <>
          <div className="mt-3 rounded-card bg-brand p-4 text-white">
            <div className="text-[13px] font-bold text-[#DAD4F0]">{heroNombre} · {p.titulo}</div>
            <div className="mt-0.5 font-display text-[42px] font-semibold leading-[1.15]">{money(s.dinero)}</div>
            <div className="text-[13px] font-bold text-[#DAD4F0]">{compare}</div>
            <div className="mt-3.5 rounded-[20px] bg-white p-3.5 text-ink">
              <div className="text-[13px] font-extrabold text-[#2F5A12]">Efectivo para recoger</div>
              {sinGastos ? (
                <>
                  <div className="font-display text-[26px] font-semibold leading-[1.2] text-ink2">No disponible</div>
                  <div className="mt-0.5 text-[13px] font-bold text-ink2">Sin registro de gastos en estas fechas (anterior a la nueva etapa). Efectivo vendido: {money(s.efectivo)}.</div>
                </>
              ) : (
                <>
                  <div className="font-display text-[34px] font-semibold leading-[1.15]">{moneyN(s.aRecoger)}</div>
                  <div className="mt-0.5 text-[13px] font-bold text-ink2">Efectivo {money(s.efectivoBruto)} − gastos en efectivo {money(s.gastosEfectivo)}</div>
                </>
              )}
            </div>
            <div className="mt-2 flex gap-2">
              {([['Nequi', s.nequi], ['Llave', s.llave]] as const).map(([t, v]) => (
                <div key={t} className="flex-1 rounded-2xl bg-white/[0.16] px-3 py-2.5">
                  <div className="text-[13px] font-extrabold text-[#DAD4F0]">{t}</div>
                  <div className="font-display text-lg font-semibold leading-[1.2]">{money(v)}</div>
                  <div className="text-[13px] font-bold text-[#DAD4F0]">{pct(v, s.dinero)}% · a la cuenta</div>
                </div>
              ))}
            </div>
            {s.sinDesglose > 0 && <div className="mt-2 rounded-2xl bg-white/[0.16] px-3 py-2 text-[13px] font-bold text-[#DAD4F0]">Incluye {money(s.sinDesglose)} de ventas anteriores al {r.primera_orden ? fechaCorta(r.primera_orden) : 'modelo de órdenes'}: se conoce el total, no el medio de pago.</div>}
          </div>

          <div className="mt-2.5 flex gap-2">
            {([[String(s.unidades), 'helados'], [String(s.ordenes), 'ventas'], [money(s.ticket), 'por venta']] as const).map(([v, t]) => (
              <div key={t} className="flex-1 rounded-[18px] bg-white px-3 py-2.5"><div className="font-display text-xl font-semibold">{v}</div><div className="text-[13px] font-bold text-ink2">{t}</div></div>
            ))}
          </div>

          <h2 className="mb-0 mt-5 font-display text-xl font-semibold">Descuentos y precios especiales</h2>
          <BloqueAjustes datos={r.ajustes_precio} sede={sede} />
          <div className="mt-1.5 text-[13px] font-bold text-ink2">Ventas netas cuenta lo vendido en el período (incluye los fiados); el "dinero" de arriba cuenta lo que ya entró.</div>

          <h2 className="mb-0 mt-5 font-display text-xl font-semibold">Ventas por día</h2>
          <div className="mt-2.5 rounded-card bg-white p-3.5">
            <div className="flex h-[120px] items-end gap-0.5">
              {serie.map((d) => {
                const futuro = d.fecha > hoy
                const v = valorDia(d)
                const alto = (x: number) => (x ? Math.max(3, Math.round((x / max) * H)) : 0)
                return (
                  <div key={d.fecha} className="flex h-[120px] flex-1 flex-col justify-end" title={`${fechaCorta(d.fecha)}: ${money(v)}`}>
                    {futuro ? <div className="w-full bg-brand-soft" style={{ height: 3 }} />
                      : sede === 'A' ? (<>
                        <div className="w-full rounded-t-[3px]" style={{ height: alto(d.gacha), background: '#B3A6E0' }} />
                        <div className="w-full" style={{ height: alto(d.principal) || (d.gacha ? 0 : 2), background: d.principal ? '#4A388E' : '#ECE9F5' }} />
                      </>) : <div className="w-full rounded-t-[3px]" style={{ height: v ? Math.max(4, Math.round((v / max) * H)) : 2, background: v ? (sede === 'principal' ? '#4A388E' : '#9B8BD6') : '#ECE9F5' }} />}
                  </div>
                )
              })}
            </div>
            <div className="mt-1.5 flex justify-between text-[13px] font-bold text-ink2"><span>{fechaCorta(p.desde)}</span><span>{fechaCorta(p.hasta)}</span></div>
            <div className="mt-2 flex items-center justify-between">
              <div className="text-[13px] font-extrabold">Mejor día: {valorDia(mejor) > 0 ? `${fechaCorta(mejor.fecha)} · ${money(valorDia(mejor))}` : 'sin ventas'}</div>
              {sede === 'A' && <div className="flex gap-2.5 text-[13px] font-extrabold"><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-[3px] bg-brand" />Principal</span><span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-[3px] bg-[#B3A6E0]" />Gacha</span></div>}
            </div>
          </div>

          {sede === 'A' && (
            <>
              <h2 className="mb-0 mt-5 font-display text-xl font-semibold">Por sede</h2>
              <div className="mt-2.5 rounded-card bg-white px-3.5 pb-1 pt-3.5">
                {(['principal', 'gacha'] as const).map((x) => {
                  const t = resumir(r, x)
                  return (
                    <div key={x} className="mb-3">
                      <div className="flex justify-between text-sm font-extrabold"><span>{x === 'gacha' ? 'Gacha' : 'Principal'}</span><span>{money(t.dinero)} · {pct(t.dinero, s.dinero)}%</span></div>
                      <div className="mt-1.5 h-3 rounded-md bg-line"><div className="h-3 rounded-md" style={{ width: `${pct(t.dinero, s.dinero)}%`, background: x === 'principal' ? '#4A388E' : '#9B8BD6' }} /></div>
                      <div className="mt-1 text-[13px] font-bold text-ink2">Efectivo {money(t.efectivo)} · Nequi {money(t.nequi)} · Llave {money(t.llave)}</div>
                    </div>
                  )
                })}
              </div>
            </>
          )}

          <h2 className="mb-0 mt-5 font-display text-xl font-semibold">Gastos descontados</h2>
          <div className="mt-2.5 rounded-card bg-white p-3.5">
            {sinGastos ? (
              <div className="rounded-2xl bg-warn-bg px-3 py-3 text-[13px] font-extrabold leading-[1.4] text-warn">{notaGastos}</div>
            ) : (
              <>
                <div className="flex justify-between text-[15px] font-extrabold"><span>Total de gastos</span><span className="text-err">− {money(s.gastosTotal)}</span></div>
                <div className="mt-1 flex justify-between text-sm font-bold text-ink2"><span>Ventas menos gastos</span><span className="font-extrabold text-ink">{moneyN(s.dinero - s.gastosTotal)}</span></div>
                {notaGastos && <div className="mt-2 rounded-[14px] bg-warn-bg px-3 py-2 text-[13px] font-extrabold text-warn">{notaGastos}</div>}
                {s.gastos.length > 0 ? (
                  <>
                    <div className="mt-3">
                      {porCat.map(({ id, t }) => (
                        <div key={id} className="mb-2.5"><div className="flex justify-between text-sm font-extrabold"><span>{categoria(id).label}</span><span>{money(t)}</span></div>
                          <div className="mt-1 h-2 rounded bg-line"><div className="h-2 rounded bg-err" style={{ width: `${pct(t, s.gastosTotal)}%` }} /></div></div>
                      ))}
                    </div>
                    <div className="mt-1.5">
                      {s.gastos.map((g) => (
                        <div key={g.id} className="flex justify-between gap-2 border-t border-line py-2.5">
                          <div className="min-w-0"><div className="text-[15px] font-extrabold leading-[1.2]">{g.concepto}</div><div className="text-[13px] font-bold text-ink2">{fechaCorta(g.fecha)} · {categoria(g.categoria).label} · {g.sede === 'gacha' ? 'Gacha' : 'Principal'}</div></div>
                          <div className="whitespace-nowrap text-[15px] font-extrabold">{money(g.monto)}</div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : <div className="pb-1 pt-3.5 text-center text-sm font-bold text-ink2">No hay gastos en estas fechas.</div>}
              </>
            )}
          </div>

          <h2 className="mb-0 mt-5 font-display text-xl font-semibold">Sabores: unidades y dinero</h2>
          <div className="mt-2.5 rounded-card bg-white px-3.5 py-1.5">
            {sabores.map((f, i) => {
              const color = todos.find((x) => x.id === f.id)?.dark ?? '#5B5280'
              return (
                <div key={f.id} className="flex items-center gap-2.5 border-t border-line py-2 first:border-t-0">
                  <div className="w-[30px] text-center font-display text-[15px] font-semibold text-[#9C97B5]">{i + 1}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between text-[13px] font-extrabold"><span>{lab[f.id] ?? 'Sabor'}</span><span>{f.unidades} u. · {money(f.dinero)}</span></div>
                    <div className="mt-1.5 h-2 rounded bg-line"><div className="h-2 rounded" style={{ background: color, width: `${Math.max(3, Math.round((f.unidades / topU) * 100))}%` }} /></div>
                  </div>
                </div>
              )
            })}
            {sabores.length === 0 && <div className="py-4 text-center text-[13px] font-bold text-ink2">No hay ventas en estas fechas.</div>}
          </div>

          <div className="mt-3 text-center text-[13px] font-bold leading-[1.4] text-ink2">
            Los helados cuentan el día en que se vendieron; el dinero de una deuda fiada, el día en que se paga. Incluye sabores que ya no se venden (como Mora mini). "Efectivo para recoger" usa la misma fórmula del Recaudo.
          </div>
        </>
      )}
    </div>
  )
}
