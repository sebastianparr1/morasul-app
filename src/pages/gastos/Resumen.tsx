import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../auth/AuthContext'
import { supabase } from '../../lib/supabase'
import { reintentar, useCola } from '../../lib/cola'
import { CATEGORIAS, categoria, quincena, useGastos, type Gasto } from '../../lib/gastos'
import { usePerfiles } from '../../lib/envios'
import { fechaBogota, fechaCorta, finDeMes, hoyBogota, nombreMes } from '../../lib/fechas'
import { money, uuid } from '../../lib/formato'
import { sedesDe } from '../../lib/permisos'
import { useEnLinea } from '../../lib/useEnLinea'
import { Cerrar, Hoja } from '../../components/Hoja'
import ErrorConsulta from '../../components/ErrorConsulta'

type Fila = Gasto & { local?: 'por_enviar' | 'error'; localError?: string; blob?: Blob | null }
const nombreSede = (s: string) => (s === 'gacha' ? 'Gacha' : 'Principal')

export default function Resumen({ aviso, mes, onQuitarMes }: { aviso: (t: string) => void; mes?: string; onQuitarMes?: () => void }) {
  const { perfil } = useAuth()
  const gastos = useGastos()
  const perfiles = usePerfiles()
  const { items } = useCola()
  const hoy = hoyBogota()
  const nom = mes ? nombreMes(mes) : ''
  const q = mes ? { desde: mes, hasta: finDeMes(mes), titulo: `${nom.charAt(0).toUpperCase() + nom.slice(1)} ${mes.slice(0, 4)}` } : quincena(hoy)
  const esAdmin = perfil!.rol === 'admin'
  const [filtro, setFiltro] = useState<'Todas' | 'principal' | 'gacha'>('Todas')
  const [sel, setSel] = useState<string | null>(null)

  const filas = useMemo<Fila[]>(() => {
    // Gastos hechos en este celular que el servidor aún no tiene
    const locales: Fila[] = items.flatMap((i) => i.tipo === 'gasto' && i.estado !== 'enviada' ? [{
      id: i.id, fecha: fechaBogota(i.creado), sede: i.sede, categoria: i.categoria, concepto: i.concepto, monto: i.monto, origen: i.origen,
      foto_path: i.fotoPath ?? null, creado_por: i.usuarioId, creado_en: new Date(i.creado).toISOString(), editado: false, anulado: false, motivo_cambio: null,
      local: i.estado === 'error' ? 'error' as const : 'por_enviar' as const, localError: i.error, blob: i.foto,
    }] : [])
    return [...locales, ...(gastos.data ?? [])].sort((a, b) => (b.fecha === a.fecha ? b.creado_en.localeCompare(a.creado_en) : b.fecha.localeCompare(a.fecha)))
  }, [gastos.data, items])

  const deQuincena = filas.filter((g) => g.fecha >= q.desde && g.fecha <= q.hasta)
  const total = deQuincena.reduce((a, g) => a + g.monto, 0)
  const efectivo = deQuincena.filter((g) => g.origen === 'efectivo').reduce((a, g) => a + g.monto, 0)
  const porCat = CATEGORIAS.map((c) => ({ c, t: deQuincena.filter((g) => g.categoria === c.id).reduce((a, g) => a + g.monto, 0) }))
    .filter((x) => x.t > 0).sort((a, b) => b.t - a.t)
  const lista = filas.filter((g) => (filtro === 'Todas' || g.sede === filtro) && (!mes || (g.fecha >= q.desde && g.fecha <= q.hasta)))
  const detalle = filas.find((g) => g.id === sel) ?? null
  const hayFiltro = sedesDe(perfil!.rol).length > 1

  return (
    <div>
      <div className="mt-3.5 rounded-card bg-brand p-4 text-white">
        <div className="text-[13px] font-bold text-[#DAD4F0]">{q.titulo}</div>
        <div className="mt-0.5 font-display text-[40px] font-semibold leading-[1.15]">{money(total)}</div>
        <div className="mt-2.5 flex gap-2.5">
          <div className="flex-1 rounded-[14px] bg-white/[0.16] px-3 py-2"><div className="text-[13px] font-bold text-[#DAD4F0]">Efectivo</div><div className="font-display text-lg font-semibold">{money(efectivo)}</div></div>
          <div className="flex-1 rounded-[14px] bg-white/[0.16] px-3 py-2"><div className="text-[13px] font-bold text-[#DAD4F0]">Nequi</div><div className="font-display text-lg font-semibold">{money(total - efectivo)}</div></div>
        </div>
      </div>

      {porCat.length > 0 && (
        <>
          <h2 className="mb-0 mt-5 font-display text-xl font-semibold">Por categoría</h2>
          <div className="mt-2.5 rounded-card bg-white px-3.5 py-1.5">
            {porCat.map(({ c, t }) => (
              <div key={c.id} className="border-t border-line py-2 first:border-t-0">
                <div className="flex justify-between text-[13px] font-extrabold"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c.dot }} />{c.label}</span><span>{money(t)}</span></div>
                <div className="mt-1.5 h-2 rounded bg-line"><div className="h-2 rounded" style={{ background: c.dot, width: `${total ? Math.max(2, Math.round((t / total) * 100)) : 0}%` }} /></div>
              </div>
            ))}
          </div>
        </>
      )}

      <h2 className="mb-0 mt-5 font-display text-xl font-semibold">Historial de gastos{mes ? ` de ${nom}` : ''}</h2>
      {mes && onQuitarMes && <button onClick={onQuitarMes} className="mt-1 h-11 rounded-full bg-brand-soft px-4 text-[13px] font-extrabold text-brand">Ver todos los gastos</button>}
      {hayFiltro && (
        <div className="mt-2.5 flex gap-1.5 rounded-2xl bg-[#D8DCE8] p-1">
          {(['Todas', 'principal', 'gacha'] as const).map((f) => (
            <button key={f} onClick={() => setFiltro(f)} className={`h-11 flex-1 rounded-xl text-sm font-extrabold ${filtro === f ? 'bg-brand text-white' : 'bg-transparent text-brand'}`}>{f === 'Todas' ? 'Todas' : nombreSede(f)}</button>
          ))}
        </div>
      )}

      {gastos.isPending && !gastos.data && <div className="mt-2.5 h-32 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {gastos.isError && !gastos.data && <ErrorConsulta error={gastos.error} que="el historial de gastos" onReintentar={() => void gastos.refetch()} className="mt-2.5" />}

      <div className="mt-2.5 rounded-card bg-white px-3.5 py-1">
        {lista.map((g) => {
          const c = categoria(g.categoria)
          return (
            <button key={g.id} onClick={() => setSel(g.id)} className="flex min-h-[76px] w-full items-center gap-2.5 border-0 border-t border-line bg-transparent py-2.5 text-left first:border-t-0">
              <div className="w-2.5 self-stretch rounded-[5px]" style={{ background: c.dot }} />
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-extrabold leading-[1.15]">{g.concepto}</div>
                <div className="text-[13px] font-bold text-ink2">{fechaCorta(g.fecha)} · {c.label} · {nombreSede(g.sede)}</div>
                <div className="mt-[3px] flex flex-wrap items-center gap-1.5">
                  <span className="text-[13px] font-bold text-ink2">{(g.creado_por && perfiles.data?.[g.creado_por]) || '—'} · {g.origen === 'efectivo' ? 'Efectivo' : 'Nequi'}</span>
                  {(g.foto_path || g.blob) && <span className="rounded-full bg-brand-soft px-2.5 py-px text-[13px] font-extrabold text-brand">Recibo</span>}
                  {g.editado && <span className="rounded-full bg-warn-bg px-2.5 py-px text-[13px] font-extrabold text-warn">Editado</span>}
                  {g.local === 'por_enviar' && <span className="rounded-full bg-warn-bg px-2.5 py-px text-[13px] font-extrabold text-warn">Por enviar</span>}
                  {g.local === 'error' && <span className="rounded-full bg-err-bg px-2.5 py-px text-[13px] font-extrabold text-err-dark">No se pudo enviar</span>}
                </div>
              </div>
              <div className="font-display text-lg font-semibold">{money(g.monto)}</div>
            </button>
          )
        })}
        {gastos.data && lista.length === 0 && <div className="py-6 text-center text-sm font-bold text-ink2">Aún no hay gastos.</div>}
      </div>
      <div className="mt-2.5 text-center text-[13px] font-bold text-ink2">Toca un gasto para verlo. Solo el admin puede editarlo o anularlo, siempre con motivo.</div>

      {detalle && <Detalle g={detalle} esAdmin={esAdmin} quien={(detalle.creado_por && perfiles.data?.[detalle.creado_por]) || '—'} onClose={() => setSel(null)} aviso={aviso} />}
    </div>
  )
}

function Detalle({ g, esAdmin, quien, onClose, aviso }: { g: Fila; esAdmin: boolean; quien: string; onClose: () => void; aviso: (t: string) => void }) {
  const qc = useQueryClient()
  const enLinea = useEnLinea()
  const [modo, setModo] = useState<'ver' | 'editar' | 'anular'>('ver')
  const [monto, setMonto] = useState(String(g.monto))
  const [concepto, setConcepto] = useState(g.concepto)
  const [cat, setCat] = useState(g.categoria)
  const [motivo, setMotivo] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const idCambio = useRef(uuid()) // mismo UUID si el envío se repite
  const c = categoria(g.categoria)
  const puedeCambiar = esAdmin && !g.local

  // Foto: la del celular si aún no se ha enviado; si no, un enlace temporal del servidor (necesita señal)
  useEffect(() => {
    let vivo = true
    let objeto: string | null = null
    if (g.blob) { objeto = URL.createObjectURL(g.blob); setUrl(objeto) }
    else if (g.foto_path && enLinea) {
      supabase.storage.from('recibos').createSignedUrl(g.foto_path, 600).then(({ data }) => { if (vivo) setUrl(data?.signedUrl ?? null) })
    }
    return () => { vivo = false; if (objeto) URL.revokeObjectURL(objeto) }
  }, [g.blob, g.foto_path, enLinea])

  const montoNum = parseInt(monto.replace(/\D/g, '') || '0', 10)
  const valido = motivo.trim() !== '' && enLinea && !trabajando && (modo === 'anular' || (montoNum > 0 && concepto.trim() !== ''))

  async function guardar() {
    setTrabajando(true); setError(null)
    const { error: e } = modo === 'anular'
      ? await supabase.rpc('anular_gasto', { p_cambio_id: idCambio.current, p_gasto_id: g.id, p_motivo: motivo.trim() })
      : await supabase.rpc('editar_gasto', { p_cambio_id: idCambio.current, p_gasto_id: g.id, p_monto: montoNum, p_concepto: concepto.trim(), p_categoria: cat, p_motivo: motivo.trim() })
    setTrabajando(false)
    if (e) return setError(e.message)
    await qc.invalidateQueries({ queryKey: ['gastos'] })
    aviso(modo === 'anular' ? 'Gasto anulado' : 'Gasto editado')
    onClose()
  }

  const Fila = ({ k, v, borde = true }: { k: string; v: string; borde?: boolean }) => (
    <div className={`flex justify-between py-[9px] text-sm font-bold ${borde ? 'border-t border-[#D8DCE8]' : ''}`}><span className="text-ink2">{k}</span><span className="font-extrabold">{v}</span></div>
  )

  return (
    <Hoja onClose={onClose}>
      {modo === 'ver' ? (
        <>
          <div className="mt-3.5 flex items-center justify-between">
            <h2 className="m-0 flex-1 pr-2 font-display text-[22px] font-semibold">{g.concepto}</h2>
            <div className="font-display text-[26px] font-semibold text-brand">{money(g.monto)}</div>
          </div>
          <div className="mt-2 rounded-[18px] bg-bg px-3.5 py-1">
            <Fila k="Categoría" v={c.label} borde={false} />
            <Fila k="Sede" v={nombreSede(g.sede)} />
            <Fila k="Salió de" v={g.origen === 'efectivo' ? 'Efectivo' : 'Nequi'} />
            <Fila k="Lo registró" v={quien} />
            <Fila k="Fecha" v={`${fechaCorta(g.fecha)} ${g.fecha.slice(0, 4)}`} />
          </div>
          {url ? <img src={url} alt="Recibo" className="mt-3 max-h-[320px] w-full rounded-[18px] object-contain bg-bg" />
            : (g.foto_path || g.blob) ? <div className="mt-3 flex h-[120px] items-center justify-center rounded-[18px] bg-brand-soft px-4 text-center text-sm font-extrabold text-brand">{enLinea ? 'Cargando foto…' : 'Foto del recibo guardada. Necesitas señal para verla.'}</div>
            : <div className="mt-3 text-sm font-bold text-ink2">Sin foto del recibo.</div>}
          {g.editado && <div className="mt-2.5 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-bold leading-[1.35] text-warn">Editado por el admin. Motivo: {g.motivo_cambio}</div>}
          {g.local && <div className="mt-2.5 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-bold text-warn">{g.local === 'error' ? `No se pudo enviar. ${g.localError ?? ''}` : 'Por enviar: se manda sola cuando haya señal.'}{g.local === 'error' && <button onClick={() => reintentar(g.id)} className="ml-2 h-11 rounded-full bg-brand px-4 text-[13px] font-extrabold text-white">Reintentar</button>}</div>}
          {puedeCambiar && (
            <>
              <button onClick={() => setModo('editar')} className="mt-4 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Editar gasto</button>
              <button onClick={() => setModo('anular')} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-err bg-white text-base font-extrabold text-err">Anular gasto</button>
              <div className="mt-2 text-center text-[13px] font-bold text-ink2">Editar y anular son solo para el admin.</div>
            </>
          )}
          {!puedeCambiar && !g.local && <button onClick={onClose} className="mt-4 block h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Cerrar</button>}
        </>
      ) : (
        <>
          <div className="mt-3.5 flex items-center justify-between"><h2 className="m-0 font-display text-[22px] font-semibold">{modo === 'anular' ? 'Anular gasto' : 'Editar gasto'}</h2><Cerrar onClose={onClose} /></div>
          {modo === 'editar' && (
            <>
              <div className="mt-3 text-[13px] font-extrabold text-ink2">Monto</div>
              <div className="mt-1.5 flex items-center gap-2.5">
                <button aria-label="Menos" onClick={() => setMonto(String(Math.max(500, montoNum - 500)))} className="h-12 w-12 rounded-full bg-bg text-[22px] font-extrabold text-brand">−</button>
                <input inputMode="numeric" value={montoNum ? money(montoNum) : ''} onChange={(e) => setMonto(e.target.value.replace(/\D/g, ''))} className="box-border h-12 flex-1 rounded-[14px] border-2 border-lila bg-white text-center font-display text-[26px] font-semibold outline-none" />
                <button aria-label="Más" onClick={() => setMonto(String(montoNum + 500))} className="h-12 w-12 rounded-full bg-bg text-[22px] font-extrabold text-brand">+</button>
              </div>
              <div className="mt-3 text-[13px] font-extrabold text-ink2">¿En qué?</div>
              <input value={concepto} onChange={(e) => setConcepto(e.target.value)} className="mt-1.5 box-border h-12 w-full rounded-[14px] border-2 border-lila px-3 text-[15px] font-bold outline-none" />
              <div className="mt-2.5 flex flex-wrap gap-2">
                {CATEGORIAS.map((k) => (
                  <button key={k.id} onClick={() => setCat(k.id)} className="flex h-11 items-center gap-2 rounded-full px-3.5 text-sm font-extrabold" style={{ background: k.bg, border: `3px solid ${cat === k.id ? k.dot : 'transparent'}` }}>
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: k.dot }} />{k.label}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="mt-3 text-[13px] font-extrabold text-ink2">Motivo (obligatorio)</div>
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: me equivoqué en el monto" className="mt-1.5 box-border h-12 w-full rounded-[14px] border-2 border-lila px-3 text-[15px] font-bold outline-none" />
          {!enLinea && <div className="mt-2 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">Sin conexión. Editar o anular necesita señal.</div>}
          {error && <div className="mt-2 rounded-[14px] bg-err-bg px-3 py-2.5 text-[13px] font-extrabold text-err-dark">{error}</div>}
          <button onClick={guardar} disabled={!valido} className={`mt-3.5 block h-14 w-full rounded-[20px] text-[17px] font-extrabold text-white ${valido ? (modo === 'anular' ? 'bg-err' : 'bg-brand') : 'bg-[#B8B2D0]'}`}>{trabajando ? 'Guardando…' : modo === 'anular' ? 'Anular este gasto' : 'Guardar cambios'}</button>
          <button onClick={() => setModo('ver')} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Cancelar</button>
        </>
      )}
    </Hoja>
  )
}
