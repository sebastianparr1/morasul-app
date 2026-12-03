import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { categoria, quincena } from '../lib/gastos'
import { fechaBogota, fechaCorta, finDeMes, horaBogota, hoyBogota, nombreMes, sumarDias, diasEntre } from '../lib/fechas'
import { money } from '../lib/formato'
import BloqueAjustes from '../components/BloqueAjustes'
import { esEliminacion, resumir, serieDiaria, porSabor, type Reporte } from '../lib/reporte'
import { etiquetasSabores } from '../lib/sabores'
import { useEnLinea } from '../lib/useEnLinea'

interface FilaInforme { periodo_inicio: string; periodo_fin: string; generado_en: string; pdf_path: string | null; datos: Reporte }
const moneyN = (n: number) => (n < 0 ? '−' : '') + money(Math.abs(n))
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const cuandoTs = (ts: string) => { const ms = new Date(ts).getTime(); return `${fechaCorta(fechaBogota(ms))}, ${horaBogota(ms)}` }
const nomSede = (s: string) => (s === 'gacha' ? 'Gacha' : 'Principal')

/** "1 – 15 nov 2026" */
const tituloQuincena = (d: string, h: string) => `${Number(d.slice(8))} – ${Number(h.slice(8))} ${fechaCorta(h).split(' ')[1]} ${h.slice(0, 4)}`
const largo = (iso: string) => `${Number(iso.slice(8))} de ${nombreMes(iso)} de ${iso.slice(0, 4)}`

/** Quincenas ya cerradas, de la más reciente a la más antigua, hasta la que contiene la primera venta */
function quincenasCerradas(hoy: string, primera: string): { desde: string; hasta: string }[] {
  const out: { desde: string; hasta: string }[] = []
  let { desde } = quincena(hoy)
  for (let i = 0; i < 60; i++) {
    // quincena anterior a `desde`
    const ultimo = sumarDias(desde, -1)
    const ini = Number(ultimo.slice(8)) > 15 ? `${ultimo.slice(0, 8)}16` : `${ultimo.slice(0, 8)}01`
    const fin = Number(ini.slice(8)) === 16 ? finDeMes(ini) : `${ini.slice(0, 8)}15`
    out.push({ desde: ini, hasta: fin })
    desde = ini
    if (ini <= primera) break
  }
  return out
}

async function mensajeError(e: unknown): Promise<string> {
  try { const j = await (e as { context?: Response }).context?.json?.(); if (j?.error) return String(j.error) } catch { /* sin cuerpo */ }
  return (e as Error)?.message ?? 'No se pudo generar el informe'
}

export default function Informes() {
  const hoy = hoyBogota()
  const enLinea = useEnLinea()
  const qc = useQueryClient()
  const [abierto, setAbierto] = useState<{ desde: string; hasta: string } | null>(null)
  const [verMas, setVerMas] = useState(false)
  const [generando, setGenerando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const informes = useQuery({
    queryKey: ['informes'],
    queryFn: async () => {
      const { data, error: e } = await supabase.from('informes').select('periodo_inicio, periodo_fin, generado_en, pdf_path, datos').order('periodo_inicio', { ascending: false })
      if (e) throw new Error(e.message)
      return (data ?? []) as unknown as FilaInforme[]
    },
  })
  const primera = useQuery({
    queryKey: ['primera-venta'],
    queryFn: async () => {
      const { data, error: e } = await supabase.from('sales_log').select('date').order('date', { ascending: true }).limit(1)
      if (e) throw new Error(e.message)
      return (data?.[0]?.date as string | undefined) ?? hoy
    },
  })

  const q = quincena(hoy)
  const cerradas = useMemo(() => quincenasCerradas(hoy, primera.data ?? hoy), [hoy, primera.data])
  const mapa = useMemo(() => new Map((informes.data ?? []).map((i) => [`${i.periodo_inicio}|${i.periodo_fin}`, i])), [informes.data])
  const detalle = abierto ? mapa.get(`${abierto.desde}|${abierto.hasta}`) ?? null : null

  async function generar(desde: string, hasta: string) {
    setGenerando(`${desde}|${hasta}`); setError(null)
    try {
      const { error: e } = await supabase.functions.invoke('generar-informe', { body: { desde, hasta } })
      if (e) { setError(await mensajeError(e)); return }
      await qc.invalidateQueries({ queryKey: ['informes'] })
    } catch (e) { setError((e as Error).message) } finally { setGenerando(null) }
  }

  async function descargar(i: FilaInforme) {
    if (!i.pdf_path) return
    const nombre = `Informe Morasul ${i.periodo_inicio} a ${i.periodo_fin}.pdf`
    const { data, error: e } = await supabase.storage.from('informes').createSignedUrl(i.pdf_path, 300, { download: nombre })
    if (e || !data) { setError('No se pudo descargar el PDF. Revisa tu conexión.'); return }
    const a = document.createElement('a'); a.href = data.signedUrl; a.download = nombre; document.body.appendChild(a); a.click(); a.remove()
  }

  const visibles = verMas ? cerradas : cerradas.slice(0, 6)

  return (
    <div className="pb-6">
      <div className="flex items-center gap-3">
        {abierto ? (
          <button onClick={() => setAbierto(null)} aria-label="Volver" className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4A388E" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
        ) : <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />}
        <div className="flex-1"><div className="text-sm font-bold text-ink2">Registro de cada quincena</div><h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Informes</h1></div>
        <div className="rounded-full bg-brand px-3.5 py-2 text-[13px] font-extrabold text-white">Solo admin</div>
      </div>

      {error && <div className="mt-3 rounded-[18px] bg-err-bg px-3.5 py-3 text-sm font-extrabold text-err-dark">{error}</div>}

      {!abierto && (
        <>
          <div className="mt-4 rounded-[18px] bg-brand-soft px-3.5 py-3 text-sm font-bold leading-[1.4] text-[#3A2D70]">El informe se crea solo el día 15 y el último día de cada mes. Queda guardado aquí para consultarlo o descargarlo en PDF.</div>
          <div className="mt-3 rounded-[22px] bg-warn-bg px-4 py-3.5">
            <div className="text-base font-extrabold text-warn">{tituloQuincena(q.desde, q.hasta)} · en curso</div>
            <div className="mt-0.5 text-sm font-bold text-warn">Se genera el {largo(q.hasta).replace(/ de \d{4}$/, '')} al cerrar el día.</div>
          </div>

          {informes.isPending && !informes.data && <div className="mt-3 h-28 animate-pulse rounded-[22px] bg-[#DCD8EC]" />}
          {!enLinea && !informes.data && <div className="mt-3 rounded-card bg-warn-bg px-4 py-5 text-center text-[15px] font-extrabold text-warn">Sin conexión. Los informes necesitan señal.</div>}

          {informes.data && visibles.map((c) => {
            const i = mapa.get(`${c.desde}|${c.hasta}`)
            const clave = `${c.desde}|${c.hasta}`
            if (!i) {
              return (
                <div key={clave} className="mt-3 rounded-[22px] bg-white px-4 py-3.5">
                  <div className="flex items-center justify-between"><div className="text-[17px] font-extrabold">{tituloQuincena(c.desde, c.hasta)}</div><span className="rounded-full bg-[#ECE9F5] px-3 py-1 text-[13px] font-extrabold text-ink2">Sin generar</span></div>
                  <div className="mt-1 text-sm font-bold text-ink2">Esta quincena no tiene informe todavía.</div>
                  <button onClick={() => generar(c.desde, c.hasta)} disabled={!!generando || !enLinea} className="mt-2.5 h-12 rounded-2xl bg-brand px-5 text-[15px] font-extrabold text-white disabled:bg-[#B8B2D0]">{generando === clave ? 'Generando…' : 'Generar informe'}</button>
                </div>
              )
            }
            const s = resumir(i.datos, 'A')
            const recogido = i.datos.recaudos.reduce((a, r) => a + r.recogido, 0)
            return (
              <button key={clave} onClick={() => setAbierto(c)} className="mt-3 block w-full rounded-[22px] bg-white px-4 py-3.5 text-left">
                <div className="flex items-center justify-between"><div className="text-[17px] font-extrabold">{tituloQuincena(c.desde, c.hasta)}</div><span className="rounded-full bg-ok-bg px-3 py-1 text-[13px] font-extrabold text-[#2F5A12]">Listo</span></div>
                <div className="mt-1 text-sm font-bold text-ink2">Vendido {money(s.dinero)} · {i.datos.gastos_registro.sin_registro ? 'Sin registro de gastos' : `Gastos ${money(s.gastosTotal)}`}{recogido > 0 ? ` · Recogido ${money(recogido)}` : ''}</div>
                <div className="mt-2 text-sm font-extrabold text-brand">Abrir informe ›</div>
              </button>
            )
          })}
          {informes.data && cerradas.length > 6 && !verMas && (
            <button onClick={() => setVerMas(true)} className="mt-3 h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Ver quincenas anteriores ({cerradas.length - 6})</button>
          )}
        </>
      )}

      {abierto && !detalle && <div className="mt-4 rounded-card bg-white px-4 py-6 text-center text-sm font-bold text-ink2">Este informe no está disponible.</div>}
      {detalle && <VistaInforme i={detalle} onDescargar={() => descargar(detalle)} onRegenerar={() => generar(detalle.periodo_inicio, detalle.periodo_fin)} generando={generando === `${detalle.periodo_inicio}|${detalle.periodo_fin}`} enLinea={enLinea} />}
    </div>
  )
}

function VistaInforme({ i, onDescargar, onRegenerar, generando, enLinea }: { i: FilaInforme; onDescargar: () => void; onRegenerar: () => void; generando: boolean; enLinea: boolean }) {
  const d = i.datos
  const lab = useMemo(() => etiquetasSabores(d.sabores_info), [d])
  const usuario = (id: string | null) => (id && d.usuarios?.[id]) || '—'
  const t = resumir(d, 'A'), p = resumir(d, 'principal'), g = resumir(d, 'gacha')
  const sinReg = d.gastos_registro.sin_registro, parcial = d.gastos_registro.parcial
  const dias = serieDiaria(d).filter((x) => x.principal + x.gacha + x.unidades > 0)
  const sabores = porSabor(d, 'A')
  const cobradas = d.deudas.cobradas.reduce((a, x) => a + x.monto, 0)
  const pend = d.deudas.pendientes_al_cierre
  const au = d.auditoria
  const desdeG = d.gastos_registro.desde
  const lineas = (s: { lineas: { flavor_id: string; quantity: number }[] }) => s.lineas.map((l) => `${l.quantity} ${lab[l.flavor_id] ?? 'Sabor'}`).join(', ') || '—'
  const tabla = 'grid grid-cols-[1.15fr_1fr_1fr_1fr] gap-1.5 border-t border-line py-2.5 text-[13px]'
  const Titulo = ({ c }: { c: string }) => <h2 className="mb-0 mt-5 font-display text-xl font-semibold">{c}</h2>
  const Caja = ({ children }: { children: React.ReactNode }) => <div className="mt-2.5 rounded-card bg-white px-4 py-1">{children}</div>
  const Fila = ({ k, v, b, color }: { k: string; v: string; b?: boolean; color?: string }) => (
    <div className={`flex justify-between gap-2 border-t border-line py-[11px] first:border-t-0 ${b ? 'text-base font-extrabold' : 'text-[15px] font-bold'}`} style={{ color }}><span className={b ? '' : 'text-ink2'}>{k}</span><span>{v}</span></div>
  )
  const Sub = ({ c, n, vacio }: { c: string; n: number; vacio: string }) => (
    <><div className="mt-3 text-[15px] font-extrabold first:mt-0">{c}</div>{n === 0 && <div className="mt-1.5 text-sm font-bold text-ink2">{vacio}</div>}</>
  )
  const Item = ({ children }: { children: React.ReactNode }) => <div className="mt-2 border-t border-line pt-2 text-[13px] font-bold leading-[1.4] text-ink2">{children}</div>

  return (
    <div>
      <div className="mt-4 rounded-card bg-brand p-4 text-white">
        <div className="font-display text-[22px] font-semibold leading-[1.2]">Informe quincenal</div>
        <div className="mt-0.5 text-[15px] font-bold text-[#DAD4F0]">{Number(i.periodo_inicio.slice(8))} al {largo(i.periodo_fin)}</div>
        <div className="mt-0.5 text-[13px] font-bold text-[#DAD4F0]">Generado el {cuandoTs(i.generado_en)} · {d.meta?.automatico ? 'automático' : 'manual'}</div>
        <button onClick={onDescargar} disabled={!i.pdf_path || !enLinea} className="mt-3.5 h-[52px] w-full rounded-2xl bg-white text-base font-extrabold text-brand disabled:opacity-60">Descargar PDF</button>
        <button onClick={onRegenerar} disabled={generando || !enLinea} className="mt-2 h-11 w-full rounded-2xl border-2 border-white/60 bg-transparent text-sm font-extrabold text-white disabled:opacity-60">{generando ? 'Generando…' : 'Volver a generar (si hubo correcciones)'}</button>
      </div>

      <Titulo c="Resumen por sede" />
      <div className="mt-2.5 rounded-card bg-white px-3.5 py-1.5">
        <div className={`${tabla} border-t-0 font-extrabold text-ink2`}><span /><span className="text-right">Principal</span><span className="text-right">Gacha</span><span className="text-right">Total</span></div>
        {([['Helados', (x: typeof t) => String(x.unidades), false], ['Vendido', (x: typeof t) => money(x.dinero), true], ['Efectivo', (x: typeof t) => money(x.efectivo), false], ['Nequi', (x: typeof t) => money(x.nequi), false], ['Llave', (x: typeof t) => money(x.llave), false]] as const).map(([k, f, b]) => (
          <div key={k} className={`${tabla} ${b ? 'font-extrabold' : 'font-bold'}`}><span>{k}</span><span className="text-right">{f(p)}</span><span className="text-right">{f(g)}</span><span className="text-right">{f(t)}</span></div>
        ))}
        {t.sinDesglose > 0 && <div className={`${tabla} font-bold text-ink2`}><span>Sin desglose*</span><span className="text-right">{money(p.sinDesglose)}</span><span className="text-right">{money(g.sinDesglose)}</span><span className="text-right">{money(t.sinDesglose)}</span></div>}
      </div>
      <div className="mt-1.5 text-[13px] font-bold text-ink2">Los helados cuentan el día de la venta. El dinero de una deuda cuenta el día en que se paga.{t.sinDesglose > 0 ? ` *Ventas anteriores al ${d.primera_orden ? fechaCorta(d.primera_orden) : 'modelo de órdenes'}: se conoce el total, no el medio de pago.` : ''}</div>

      <Titulo c="Resultado" />
      <Caja>
        <Fila k="Ventas" v={money(t.dinero)} />
        {sinReg ? (
          <Fila k="Gastos" v="Sin registro" color="#5B5280" />
        ) : (<>
          <Fila k="Gastos" v={`− ${money(t.gastosTotal)}`} color="#B23A1E" />
          <Fila k="Ventas menos gastos" v={moneyN(t.dinero - t.gastosTotal)} b />
        </>)}
        <Fila k="Nequi y Llave (a la cuenta)" v={money(t.nequi + t.llave)} />
        {!sinReg && <Fila k="Efectivo a recoger" v={moneyN(t.aRecoger)} b color="#2F5A12" />}
      </Caja>
      <div className="mt-1.5 text-[13px] font-bold text-ink2">
        {sinReg ? `Esta quincena es anterior a la nueva etapa: los gastos no se registraban en la aplicación, por eso no se muestran (ni se ponen en $0) y no se calcula "ventas menos gastos" ni "efectivo a recoger".`
          : `Efectivo ${money(t.efectivoBruto)} (ventas y deudas cobradas) − gastos en efectivo ${money(t.gastosEfectivo)}. La base de caja no se cuenta.`}
        {parcial && desdeG ? ` Solo incluye gastos desde el ${fechaCorta(desdeG)}: antes no hay registro.` : ''}
      </div>

      <Titulo c="Descuentos y precios especiales" />
      {d.ajustes_precio ? <BloqueAjustes datos={d.ajustes_precio} sede="A" /> : <Caja><div className="py-3.5 text-sm font-bold text-ink2">Este informe se generó antes de que existieran los descuentos: no trae este detalle. Usa "Volver a generar" para incluirlo.</div></Caja>}

      <Titulo c="Gastos" />
      <Caja>
        {sinReg ? <div className="py-4 text-sm font-bold leading-[1.4] text-ink2">Sin registro de gastos: esta quincena es anterior a la nueva etapa.</div>
          : t.gastos.length === 0 ? <div className="py-4 text-center text-sm font-bold text-ink2">No hubo gastos registrados en esta quincena.</div>
          : t.gastos.map((x) => (
            <div key={x.id} className="flex justify-between gap-2 border-t border-line py-[11px] first:border-t-0">
              <div><div className="text-[15px] font-extrabold">{x.concepto}{x.editado ? ' (editado)' : ''}</div><div className="text-[13px] font-bold text-ink2">{fechaCorta(x.fecha)} · {categoria(x.categoria).label} · {nomSede(x.sede)}</div></div>
              <div className="text-[15px] font-extrabold">{money(x.monto)}</div>
            </div>
          ))}
      </Caja>

      <Titulo c="Recaudos y deudas" />
      <Caja>
        {d.recaudos.length === 0 && <div className="py-3.5 text-sm font-bold text-ink2">{sinReg ? 'Sin registro de recaudos: anterior a la nueva etapa.' : 'No hubo recaudos registrados en esta quincena.'}</div>}
        {d.recaudos.map((r) => (
          <div key={r.id} className="flex justify-between border-t border-line py-[11px] text-[15px] font-bold first:border-t-0"><span>{nomSede(r.sede)} · {fechaCorta(fechaBogota(new Date(r.hasta).getTime()))}</span>
            <span>{money(r.recogido)} <span style={{ color: Math.abs(r.diferencia) <= 500 ? '#2F5A12' : '#B23A1E' }}>{r.diferencia === 0 ? 'Coincide' : Math.abs(r.diferencia) <= 500 ? `Coincide (${r.diferencia > 0 ? '+' : '−'}${money(Math.abs(r.diferencia))})` : `${r.diferencia > 0 ? 'Sobran' : 'Faltan'} ${money(Math.abs(r.diferencia))}`}</span></span></div>
        ))}
        <Fila k="Deudas cobradas en la quincena" v={money(cobradas)} />
        <Fila k="Fiado nuevo en la quincena" v={money(d.deudas.nuevas)} />
        <Fila k="Deudas pendientes al cierre" v={money(pend.reduce((a, x) => a + x.monto, 0))} b color="#7A5A00" />
        {pend.map((x, n) => <div key={n} className="flex justify-between border-t border-line py-2 text-[13px] font-bold text-ink2"><span>{x.nombre} · {nomSede(x.sede)}</span><span>{money(x.monto)} · desde {fechaCorta(fechaBogota(new Date(x.desde).getTime()))}</span></div>)}
      </Caja>

      <Titulo c="Sabores más vendidos" />
      <Caja>
        {sabores.length === 0 && <div className="py-4 text-center text-sm font-bold text-ink2">No hubo ventas en esta quincena.</div>}
        {sabores.map((s, n) => (
          <div key={s.id} className="flex items-center gap-2.5 border-t border-line py-2.5 first:border-t-0"><div className="w-6 font-display text-[15px] font-semibold text-[#9C97B5]">{n + 1}</div><div className="flex-1 text-[15px] font-extrabold">{lab[s.id] ?? 'Sabor'}</div>
            <div className="text-right text-sm font-extrabold">{s.unidades} u.<div className="text-[13px] font-bold text-ink2">{money(s.dinero)}</div></div></div>
        ))}
      </Caja>

      <Titulo c="Desglose diario" />
      <div className="mt-2.5 rounded-card bg-white px-3.5 py-1.5">
        <div className="grid grid-cols-[1fr_1fr_1fr_1.2fr] gap-1.5 py-2 text-[13px] font-extrabold text-ink2"><span>Día</span><span className="text-right">Princ.</span><span className="text-right">Gacha</span><span className="text-right">Total $</span></div>
        {dias.map((x) => {
          const del = d.dias.filter((y) => y.fecha === x.fecha)
          const u = (s: string) => del.filter((y) => y.sede === s).reduce((a, y) => a + y.unidades, 0)
          return <div key={x.fecha} className="grid grid-cols-[1fr_1fr_1fr_1.2fr] gap-1.5 border-t border-line py-[9px] text-[13px] font-bold"><span>{fechaCorta(x.fecha)}</span><span className="text-right">{u('principal')}</span><span className="text-right">{u('gacha')}</span><span className="text-right font-extrabold">{money(x.principal + x.gacha)}</span></div>
        })}
        <div className="border-t border-line pb-1 pt-2.5 text-[13px] font-bold text-ink2">Hubo movimiento en {dias.length} de los {diasEntre(i.periodo_inicio, i.periodo_fin)} días. Unidades por sede y dinero recibido.</div>
      </div>

      <Titulo c="Auditoría" />
      <div className="mt-2.5 rounded-card bg-white px-4 py-3.5">
        <Sub c="Ventas corregidas o eliminadas" n={au.correcciones_venta.length} vacio="Ninguna." />
        {au.correcciones_venta.map((c) => <Item key={c.id}>{cuandoTs(c.cuando)} · {nomSede(c.sede)} · {usuario(c.por)}: {esEliminacion(c) ? `VENTA ELIMINADA (era ${money(c.antes.total)}: ${lineas(c.antes)})${c.antes.deuda_cancelada?.length ? `; se canceló la deuda de ${c.antes.deuda_cancelada.map((d) => d.nombre).join(', ')}` : ''}` : `${money(c.antes.total)} (${lineas(c.antes)}) → ${money(c.despues.total)} (${lineas(c.despues)})`}. Motivo: {c.motivo}</Item>)}
        <Sub c="Gastos editados o anulados" n={au.cambios_gasto.length} vacio={sinReg ? 'Sin registro (anterior a la nueva etapa).' : 'Ninguno.'} />
        {au.cambios_gasto.map((c) => <Item key={c.id}>{cuandoTs(c.cuando)} · {c.tipo === 'anulacion' ? 'Anulado' : 'Editado'} "{c.concepto}" ({nomSede(c.sede)}) por {usuario(c.por)}: {c.tipo === 'anulacion' ? money(c.antes.monto) : `${money(c.antes.monto)} → ${money(c.despues?.monto ?? 0)}`}. Motivo: {c.motivo}</Item>)}
        <Sub c="Ajustes de inventario" n={au.ajustes_inventario.length} vacio="Ninguno." />
        {au.ajustes_inventario.map((a) => <Item key={a.id}>{cuandoTs(a.cuando)} · {lab[a.flavor_id] ?? 'Sabor'} · {nomSede(a.sede)}: {a.antes} → {a.despues} ({a.despues - a.antes > 0 ? '+' : ''}{a.despues - a.antes}). {a.motivo} · {usuario(a.por)}</Item>)}
        <Sub c="Conteos" n={au.conteos.length} vacio="Ninguno." />
        {au.conteos.map((c) => <Item key={c.id}>{fechaCorta(c.fecha)} · {nomSede(c.sede)} · {c.tipo === 'inicial' ? 'Conteo inicial (nueva etapa)' : 'Conteo del viernes'} · {usuario(c.por)}: {c.sabores} sabores, {c.contado} helados contados, {c.tipo === 'inicial' ? 'sin alertas de diferencia' : `${c.diferencias} ${c.diferencias === 1 ? 'diferencia' : 'diferencias'}`}.</Item>)}
        <Sub c="Envíos con diferencia" n={au.envios_diferencia.length} vacio="Ninguno." />
        {au.envios_diferencia.map((e, n) => <Item key={n}>Envío del {fechaCorta(e.fecha_envio)}: {lab[e.flavor_id] ?? 'Sabor'} · enviados {e.enviado}, llegaron {e.recibido ?? '?'} ({e.diferencia > 0 ? '+' : ''}{e.diferencia}). Motivo: {e.motivo ?? 'sin motivo'}{e.por ? ` · ${usuario(e.por)}` : ''}</Item>)}
        <Sub c="Acciones del admin sobre envíos" n={au.acciones_envio.length} vacio="Ninguna." />
        {au.acciones_envio.map((a) => <Item key={a.id}>{cuandoTs(a.cuando)} · {a.tipo === 'devuelto' ? 'Devolvió a Principal' : 'Confirmó por Gacha'} el envío del {fechaCorta(a.fecha_envio)} · {usuario(a.por)}. Motivo: {a.motivo}</Item>)}
      </div>
      <div className="mt-3 text-center text-[13px] font-bold text-ink2">{cap(nombreMes(i.periodo_fin))} {i.periodo_fin.slice(0, 4)} · el mismo cálculo de Métricas y Recaudo.</div>
    </div>
  )
}
