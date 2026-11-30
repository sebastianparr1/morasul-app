import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useCola } from '../lib/cola'
import { categoria } from '../lib/gastos'
import { fechaBogota, fechaCorta, horaBogota } from '../lib/fechas'
import { money, uuid } from '../lib/formato'
import type { Sede } from '../lib/permisos'
import { useEnLinea } from '../lib/useEnLinea'
import Estado from '../components/Estado'
import Campana from '../components/Campana'
import { Hoja } from '../components/Hoja'

interface Calculo {
  sede: Sede; desde: string; hasta: string; hay_recaudo_anterior: boolean
  efectivo_ventas: number; efectivo_deudas: number; gastos_total: number; esperado: number; base: number; en_caja: number; digital: number
  gastos: { id: string; concepto: string; categoria: string; fecha: string; monto: number }[]
  deudas_efectivo: { nombre: string; monto: number }[]
}
interface Recaudo { id: string; sede: Sede; desde: string; hasta: string; esperado: number; recogido: number; diferencia: number; base: number; nota: string | null }

const TOLERANCIA = 500 // ±$500 se muestra como "coincide" (docs/01)
const MAX_BASE = 10_000_000

/** Campo de dinero en pesos enteros con − / + (paso configurable) */
function CampoDinero({ valor, onChange, paso, ancho = 'w-[170px]' }: { valor: number; onChange: (n: number) => void; paso: number; ancho?: string }) {
  return (
    <div className="flex items-center justify-center gap-3">
      <button type="button" aria-label="Menos" onClick={() => onChange(Math.max(0, valor - paso))} className="h-14 w-14 flex-none rounded-[18px] bg-brand-soft text-[28px] font-extrabold text-brand">−</button>
      <input inputMode="numeric" value={money(valor)} onChange={(e) => onChange(Math.min(MAX_BASE, parseInt(e.target.value.replace(/\D/g, '') || '0', 10)))} onFocus={(e) => e.target.select()}
        className={`box-border h-14 ${ancho} rounded-2xl border-2 border-lila bg-white text-center font-display text-[28px] font-semibold outline-none`} />
      <button type="button" aria-label="Más" onClick={() => onChange(Math.min(MAX_BASE, valor + paso))} className="h-14 w-14 flex-none rounded-[18px] bg-brand text-[28px] font-extrabold text-white">+</button>
    </div>
  )
}
const nombreSede = (s: Sede) => (s === 'gacha' ? 'Gacha' : 'Principal')
const moneyN = (n: number) => (n < 0 ? '−' : '') + money(Math.abs(n))
const cuando = (iso: string) => { const ms = new Date(iso).getTime(); return `${fechaCorta(fechaBogota(ms))}, ${horaBogota(ms)}` }

function chipDif(d: number): { texto: string; bg: string; fg: string } {
  if (d === 0) return { texto: 'Coincide con lo esperado', bg: '#DDF0C2', fg: '#2F5A12' }
  if (Math.abs(d) <= TOLERANCIA) return { texto: `Coincide (${d > 0 ? 'sobran' : 'faltan'} ${money(Math.abs(d))})`, bg: '#DDF0C2', fg: '#2F5A12' }
  return { texto: `${d > 0 ? 'Sobran' : 'Faltan'} ${money(Math.abs(d))}`, bg: '#FDE0DD', fg: '#8C1D18' }
}

export default function Recaudo() {
  const enLinea = useEnLinea()
  const qc = useQueryClient()
  const { items } = useCola()
  const [vista, setVista] = useState<'hoy' | 'hist'>('hoy')
  const [sede, setSede] = useState<Sede>('gacha')
  const [hoja, setHoja] = useState(false)
  const [recogido, setRecogido] = useState(0)
  const [base, setBase] = useState(0) // la base que se deja en la caja ESTA vez (se guarda en recaudos.base)
  const [hojaBase, setHojaBase] = useState(false)
  const [sugeridas, setSugeridas] = useState<Record<Sede, number>>({ gacha: 0, principal: 0 })
  const [errBase, setErrBase] = useState<string | null>(null)
  const [guardandoBase, setGuardandoBase] = useState(false)
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const idRecaudo = useRef(uuid()) // el mismo UUID mientras la hoja siga abierta: reenviar no duplica
  const bloqueo = useRef(false)

  const calculo = useQuery({
    queryKey: ['recaudo', sede], enabled: enLinea && vista === 'hoy', staleTime: 0,
    queryFn: async () => {
      const { data, error: e } = await supabase.rpc('recaudo_calculo', { p_sede: sede })
      if (e) throw new Error(e.message)
      return data as Calculo
    },
  })
  const anteriores = useQuery({
    queryKey: ['recaudos', 'lista'], enabled: enLinea || undefined,
    queryFn: async () => {
      const { data, error: e } = await supabase.from('recaudos').select('id, sede, desde, hasta, esperado, recogido, diferencia, base, nota').order('hasta', { ascending: false }).limit(50)
      if (e) throw new Error(e.message)
      return (data ?? []) as Recaudo[]
    },
  })

  const c = enLinea ? calculo.data : undefined
  const sinEnviar = items.filter((i) => i.estado !== 'enviada').length
  const dif = recogido - (c?.esperado ?? 0)
  const chip = chipDif(dif)

  function abrir() {
    if (!c) return
    idRecaudo.current = uuid(); setRecogido(Math.max(0, c.esperado)); setBase(c.base); setNota(''); setError(null); setHoja(true)
  }

  async function abrirBase() {
    setErrBase(null)
    const { data, error: e } = await supabase.from('configuracion').select('clave, valor').in('clave', ['base_caja_gacha', 'base_caja_principal'])
    if (e) { setErrBase('No se pudo leer la base actual: ' + e.message); return }
    const v = (k: string) => Number(data?.find((x) => x.clave === k)?.valor ?? 0)
    setSugeridas({ gacha: v('base_caja_gacha'), principal: v('base_caja_principal') })
    setHojaBase(true)
  }

  async function guardarBase() {
    if (guardandoBase || !enLinea) return
    setGuardandoBase(true); setErrBase(null)
    try {
      for (const s of ['gacha', 'principal'] as Sede[]) {
        const { data, error: e } = await supabase.from('configuracion').update({ valor: String(sugeridas[s]) }).eq('clave', `base_caja_${s}`).select('clave')
        if (e || !data?.length) { setErrBase(e?.message ?? 'No se pudo guardar la base (¿sigues como admin?)'); return }
      }
      await Promise.all([qc.invalidateQueries({ queryKey: ['recaudo'] }), qc.invalidateQueries({ queryKey: ['config'] })])
      setHojaBase(false)
    } catch {
      setErrBase('No hubo conexión. No se guardó nada; intenta de nuevo.')
    } finally {
      setGuardandoBase(false)
    }
  }

  async function confirmar() {
    if (!c || bloqueo.current || !enLinea) return
    bloqueo.current = true
    setGuardando(true); setError(null)
    try {
      const { error: e } = await supabase.rpc('registrar_recaudo_con_base', { p_id: idRecaudo.current, p_sede: sede, p_hasta: c.hasta, p_recogido: recogido, p_base: base, p_nota: nota.trim() || null })
      if (e) { setError(/fetch|network|Load failed/i.test(e.message) ? 'No hubo conexión. No se guardó nada; intenta de nuevo.' : e.message); return }
      await Promise.all(['recaudo', 'recaudos'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
      setHoja(false)
      setHecho(`Recogiste ${money(recogido)} en ${nombreSede(sede)}${dif === 0 ? ', justo lo esperado.' : dif > 0 ? `; sobraron ${money(dif)}.` : `; faltaron ${money(-dif)}.`} La base de ${money(base)} se quedó en la caja.`)
    } catch {
      setError('No hubo conexión. No se guardó nada; intenta de nuevo.')
    } finally {
      bloqueo.current = false
      setGuardando(false)
    }
  }

  const tab = (v: typeof vista, t: string) => <button onClick={() => setVista(v)} className={`h-11 flex-1 rounded-2xl text-[15px] font-extrabold ${vista === v ? 'bg-brand text-white' : 'bg-transparent text-brand'}`}>{t}</button>
  const chipSede = (s: Sede) => <button onClick={() => setSede(s)} className={`h-[46px] flex-1 rounded-xl text-[15px] font-extrabold ${sede === s ? 'bg-brand text-white' : 'bg-transparent text-brand'}`}>{nombreSede(s)}</button>

  return (
    <div className="pb-[110px]">
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1"><div className="text-sm font-bold text-ink2">Efectivo que recoges</div><h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Recaudo</h1></div>
        <Estado />
        <Campana />
      </div>

      <div className="mt-3.5 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">{tab('hoy', 'Recoger')}{tab('hist', 'Anteriores')}</div>

      {vista === 'hoy' && (
        <>
          <div className="mt-2.5 flex gap-1.5 rounded-2xl bg-[#D8DCE8] p-1">{chipSede('gacha')}{chipSede('principal')}</div>

          {!enLinea && <div className="mt-3 rounded-card bg-warn-bg px-4 py-5 text-center text-[15px] font-extrabold text-warn">Sin conexión. El recaudo necesita señal para calcular lo que hay que recoger.</div>}
          {enLinea && calculo.isPending && <div className="mt-3 h-48 animate-pulse rounded-card bg-[#DCD8EC]" />}
          {enLinea && calculo.isError && <div className="mt-3 rounded-[18px] bg-err-bg px-3.5 py-3 text-sm font-extrabold text-err-dark">No se pudo calcular el recaudo: {(calculo.error as Error).message}</div>}

          {sinEnviar > 0 && c && (
            <div className="mt-3 rounded-[18px] bg-warn-bg px-3.5 py-3 text-[13px] font-extrabold text-warn">
              Este celular tiene {sinEnviar} {sinEnviar === 1 ? 'cosa' : 'cosas'} por sincronizar (ventas, gastos o pagos). Espera a que se envíen: si no, el recaudo puede salir corto.
            </div>
          )}

          {c && (
            <>
              <div className="mt-3 rounded-[26px] bg-brand p-[18px] text-white">
                <div className="text-sm font-bold text-[#DAD4F0]">Debes recibir en {nombreSede(sede)}</div>
                <div className="font-display text-[46px] font-semibold leading-[1.15]">{moneyN(c.esperado)}</div>
                <div className="text-sm font-bold text-[#DAD4F0]">{c.hay_recaudo_anterior ? `Desde el último recaudo, ${cuando(c.desde)}` : `Primer recaudo: cuenta desde ${cuando(c.desde)}`}</div>
              </div>

              <div className="mt-3 rounded-card bg-white px-4 py-1.5">
                <div className="flex justify-between py-3 text-[15px] font-bold"><span className="text-ink2">Efectivo vendido</span><span>{money(c.efectivo_ventas)}</span></div>
                {c.efectivo_deudas > 0 && <div className="flex justify-between border-t border-line py-3 text-[15px] font-bold"><span className="text-ink2">Deudas cobradas en efectivo</span><span>{money(c.efectivo_deudas)}</span></div>}
                <div className="flex justify-between border-t border-line py-3 text-[15px] font-bold"><span className="text-ink2">Gastos pagados con la caja</span><span className="text-err">− {money(c.gastos_total)}</span></div>
                <div className="flex justify-between border-t border-line py-3 text-base font-extrabold"><span>Para ti</span><span>{moneyN(c.esperado)}</span></div>
              </div>
              {c.esperado < 0 && <div className="mt-2.5 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">Los gastos superan el efectivo vendido: la caja quedó corta por {money(-c.esperado)}.</div>}

              <div className="mt-3 rounded-[20px] bg-brand-soft px-4 py-3.5">
                <div className="flex justify-between text-[15px] font-extrabold text-[#3A2D70]"><span>En la caja debe haber</span><span>{moneyN(c.en_caja)}</span></div>
                <div className="mt-1 text-sm font-bold leading-[1.4] text-[#3A2D70]">Base fija {money(c.base)} + {moneyN(c.esperado)} para ti. La base se queda en la caja para los vueltos.</div>
                <button onClick={abrirBase} disabled={!enLinea} className="mt-2.5 h-11 rounded-full bg-white px-4 text-[13px] font-extrabold text-brand">Cambiar base de caja</button>
              </div>

              <h2 className="mb-0 mt-5 font-display text-xl font-semibold">Gastos descontados</h2>
              <div className="mt-2.5 rounded-card bg-white px-4 py-1">
                {c.gastos.map((g) => (
                  <div key={g.id} className="flex justify-between gap-2 border-t border-line py-[11px] first:border-t-0">
                    <div><div className="text-[15px] font-extrabold">{g.concepto}</div><div className="text-[13px] font-bold text-ink2">{categoria(g.categoria).label} · {fechaCorta(g.fecha)}</div></div>
                    <div className="text-[15px] font-extrabold">{money(g.monto)}</div>
                  </div>
                ))}
                {c.gastos.length === 0 && <div className="py-4 text-center text-sm font-bold text-ink2">Sin gastos desde el último recaudo.</div>}
              </div>
              {c.deudas_efectivo.length > 0 && (
                <>
                  <h2 className="mb-0 mt-5 font-display text-xl font-semibold">Deudas cobradas en efectivo</h2>
                  <div className="mt-2.5 rounded-card bg-white px-4 py-1">
                    {c.deudas_efectivo.map((d, i) => <div key={i} className="flex justify-between border-t border-line py-[11px] text-[15px] font-extrabold first:border-t-0"><span>{d.nombre}</span><span>{money(d.monto)}</span></div>)}
                  </div>
                </>
              )}
              <div className="mt-2 text-center text-[13px] font-bold text-ink2">Nequi y Llave ({money(c.digital)}) llegan directo a la cuenta de la empresa: no se recogen.</div>

              <div className="fixed inset-x-0 bottom-[84px] z-10 rounded-t-[28px] bg-white px-4 pb-3 pt-3.5 shadow-[0_-4px_20px_rgba(43,33,82,0.1)] lg:bottom-0 lg:left-[250px]">
                <button onClick={abrir} className="h-[60px] w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Registrar lo que recogí</button>
              </div>
            </>
          )}
        </>
      )}

      {vista === 'hist' && (
        <div className="mt-3.5 rounded-card bg-white px-4 py-1">
          {(anteriores.data ?? []).map((h) => {
            const ch = chipDif(h.diferencia)
            return (
              <div key={h.id} className="border-t border-line py-3 first:border-t-0">
                <div className="flex items-center justify-between"><div className="text-base font-extrabold">{fechaCorta(fechaBogota(new Date(h.hasta).getTime()))} · {nombreSede(h.sede)}</div><div className="font-display text-[19px] font-semibold">{money(h.recogido)}</div></div>
                <div className="mt-0.5 flex justify-between text-[13px] font-bold text-ink2"><span>Esperado {moneyN(h.esperado)}</span><span style={{ color: ch.fg }}>{h.diferencia === 0 ? 'Coincide' : `${h.diferencia > 0 ? 'Sobran' : 'Faltan'} ${money(Math.abs(h.diferencia))}`}</span></div>
                <div className="mt-0.5 text-[13px] font-bold text-ink2">Base que dejaste: {money(h.base)}</div>
                {h.nota && <div className="mt-0.5 text-[13px] font-bold text-ink2">{h.nota}</div>}
              </div>
            )
          })}
          {anteriores.isPending && enLinea && !anteriores.data && <div className="my-3 h-20 animate-pulse rounded-2xl bg-[#DCD8EC]" />}
          {anteriores.data && anteriores.data.length === 0 && <div className="py-6 text-center text-sm font-bold text-ink2">Aún no hay recaudos.</div>}
          {!enLinea && !anteriores.data && <div className="py-6 text-center text-sm font-bold text-warn">Sin conexión.</div>}
        </div>
      )}

      {hoja && c && (
        <Hoja onClose={() => setHoja(false)}>
          <h2 className="mb-0 mt-4 font-display text-2xl font-semibold">¿Cuánto recogiste en {nombreSede(sede)}?</h2>
          <div className="mt-1 text-sm font-bold text-ink2">Esperado: {moneyN(c.esperado)}</div>
          <div className="mt-4"><CampoDinero valor={recogido} onChange={setRecogido} paso={500} /></div>
          <div className="mt-2.5 text-center"><span className="inline-block rounded-full px-3.5 py-1.5 text-sm font-extrabold" style={{ background: chip.bg, color: chip.fg }}>{chip.texto}</span></div>
          <div className="mt-4 rounded-[20px] bg-bg px-3.5 py-3.5">
            <div className="text-[13px] font-extrabold text-ink2">Base que dejas en la caja esta vez</div>
            <div className="mt-2"><CampoDinero valor={base} onChange={setBase} paso={1000} ancho="w-[150px]" /></div>
            <div className="mt-2 text-center text-[13px] font-bold text-ink2">
              {base === c.base ? `Es la base sugerida de ${nombreSede(sede)}.` : `Distinta de la sugerida (${money(c.base)}). Solo cambia este recaudo.`}
              {base !== c.base && <button type="button" onClick={() => setBase(c.base)} className="ml-1.5 h-11 font-extrabold text-brand">Volver a {money(c.base)}</button>}
            </div>
          </div>
          <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={200} placeholder="Nota (opcional)" className="mt-3 box-border h-12 w-full rounded-[14px] border-2 border-lila px-3 text-[15px] font-bold outline-none" />
          {error && <div className="mt-2.5 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold text-err-dark">{error}</div>}
          <button onClick={confirmar} disabled={guardando || !enLinea} className={`mt-[18px] block h-[58px] w-full rounded-[20px] text-[17px] font-extrabold text-white ${guardando || !enLinea ? 'bg-[#B8B2D0]' : 'bg-brand'}`}>{guardando ? 'Guardando…' : 'Confirmar recaudo'}</button>
        </Hoja>
      )}

      {hojaBase && (
        <Hoja onClose={() => setHojaBase(false)}>
          <h2 className="mb-0 mt-4 font-display text-2xl font-semibold">Base de caja sugerida</h2>
          <div className="mt-1 text-sm font-bold leading-[1.4] text-ink2">Es la que aparece ya escrita al registrar cada recaudo. Cambiarla no afecta los recaudos anteriores: cada uno guarda la base que dejaste ese día.</div>
          {(['gacha', 'principal'] as Sede[]).map((s) => (
            <div key={s} className="mt-4">
              <div className="mb-1.5 text-[13px] font-extrabold text-ink2">{nombreSede(s)}</div>
              <CampoDinero valor={sugeridas[s]} onChange={(n) => setSugeridas((p) => ({ ...p, [s]: n }))} paso={1000} ancho="w-[150px]" />
            </div>
          ))}
          {errBase && <div className="mt-2.5 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold text-err-dark">{errBase}</div>}
          <div className="mt-[18px] flex gap-2.5">
            <button onClick={() => setHojaBase(false)} className="h-[56px] flex-1 rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Cancelar</button>
            <button onClick={guardarBase} disabled={guardandoBase || !enLinea} className={`h-[56px] flex-[2] rounded-[18px] text-base font-extrabold text-white ${guardandoBase || !enLinea ? 'bg-[#B8B2D0]' : 'bg-brand'}`}>{guardandoBase ? 'Guardando…' : 'Guardar base'}</button>
          </div>
        </Hoja>
      )}

      {hecho && (
        <Hoja onClose={() => { setHecho(null); setVista('hist') }}>
          <div className="pt-4 text-center">
            <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
            </div>
            <h2 className="mb-0 mt-3.5 font-display text-2xl font-semibold">Recaudo guardado</h2>
            <div className="mt-1.5 text-[15px] font-bold leading-[1.45] text-ink2">{hecho}</div>
            <button onClick={() => { setHecho(null); setVista('hist') }} className="mt-5 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Listo</button>
          </div>
        </Hoja>
      )}
    </div>
  )
}
