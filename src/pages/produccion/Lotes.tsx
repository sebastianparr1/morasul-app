import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../auth/AuthContext'
import { supabase } from '../../lib/supabase'
import { useConfig, useSabores } from '../../lib/datos'
import { diasHasta, esLoteNuevo, fechaLote, numeroLote, useAportes, useLotes, type Aporte, type Lote } from '../../lib/lotes'
import { hoyBogota } from '../../lib/fechas'
import { useEnLinea } from '../../lib/useEnLinea'
import Glifo from '../../components/Glifo'
import { Cerrar, Hoja } from '../../components/Hoja'
import ErrorConsulta from '../../components/ErrorConsulta'
import UnirLotes from '../../components/UnirLotes'

type Pestana = 'todos' | 'hoy' | 'prox'
const PAGINA = 20

export default function Lotes({ inicial, aviso }: { inicial: Pestana; aviso: (t: string) => void }) {
  const { perfil } = useAuth()
  const { todos, sabores } = useSabores()
  const { diasVence } = useConfig()
  const lotes = useLotes()
  const aportes = useAportes()
  const hoy = hoyBogota()

  const [tab, setTab] = useState<Pestana>(inicial)
  const [sabor, setSabor] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [limite, setLimite] = useState(PAGINA)
  const [sel, setSel] = useState<string | null>(null)
  const [uniendo, setUniendo] = useState<{ destino?: string } | null>(null)
  const puedeUnir = perfil?.rol === 'admin' || perfil?.rol === 'production'
  const hayQueUnir = (lotes.data ?? []).some((l, i, a) => l.estado === 'activo' && a.some((o, j) => j !== i && o.estado === 'activo' && o.flavor_id === l.flavor_id))

  const filas = useMemo(
    () => (lotes.data ?? []).map((l) => ({ l, dias: diasHasta(l.fecha_vencimiento, hoy), s: todos.find((x) => x.id === l.flavor_id) })),
    [lotes.data, todos, hoy],
  )
  const vigentes = filas.filter((f) => f.l.estado === 'activo')
  const urgentes = vigentes.filter((f) => f.dias >= 0 && f.dias <= diasVence).sort((a, b) => a.dias - b.dias)
  const cercano = [...vigentes].filter((f) => f.dias >= 0).sort((a, b) => a.dias - b.dias)[0]

  let lista = filas
  if (tab === 'hoy') lista = filas.filter((f) => f.l.fecha_fabricacion === hoy)
  if (tab === 'prox') lista = urgentes.length ? urgentes : [...vigentes].filter((f) => f.dias >= 0).sort((a, b) => a.dias - b.dias).slice(0, 12)
  if (sabor) lista = lista.filter((f) => f.l.flavor_id === sabor)
  const t = q.trim().toLowerCase()
  if (t) lista = lista.filter((f) => (/^\d+$/.test(t) ? (esLoteNuevo(f.l.codigo) ? numeroLote(f.l.codigo).includes(t) : f.l.codigo.toLowerCase().includes(t)) : f.l.codigo.toLowerCase().includes(t)))
  const mostradas = tab === 'todos' ? lista.slice(0, limite) : lista
  const detalle = filas.find((f) => f.l.id === sel) ?? null

  const seg = (k: Pestana, txt: string, flex = 1) => (
    <button onClick={() => { setTab(k); setLimite(PAGINA) }} style={{ flex }} className={`h-[46px] rounded-2xl text-sm font-extrabold ${tab === k ? 'bg-brand text-white' : 'bg-transparent text-brand'}`}>{txt}</button>
  )
  const chip = (id: string | null, txt: string, punto: string) => (
    <button key={id ?? 'todos'} onClick={() => { setSabor(id); setLimite(PAGINA) }}
      className="flex h-11 flex-none items-center gap-1.5 rounded-full px-3.5 text-[13px] font-extrabold"
      style={{ background: sabor === id ? '#4A388E' : '#FFFFFF', color: sabor === id ? '#FFFFFF' : '#2B2152' }}>
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: punto }} />{txt}
    </button>
  )

  return (
    <div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-card bg-brand p-3.5 text-white">
          <div className="text-[13px] font-bold text-[#DAD4F0]">Más cercano a vencer</div>
          <div className="mt-1 font-display text-[22px] font-semibold leading-[1.15]">{cercano ? fechaLote(cercano.l.fecha_vencimiento, hoy) : '—'}</div>
          <div className="text-[13px] font-bold text-[#DAD4F0]">{cercano ? (cercano.dias === 0 ? 'vence hoy' : `en ${cercano.dias} días`) : 'sin lotes'}</div>
        </div>
        <div className="rounded-card p-3.5" style={{ background: urgentes.length ? '#FDE0DD' : '#DDF0C2', color: urgentes.length ? '#8C1D18' : '#2F5A12' }}>
          <div className="text-[13px] font-bold">Alerta ({diasVence} días)</div>
          <div className="mt-1 font-display text-[22px] font-semibold leading-[1.15]">{urgentes.length ? `${urgentes.length} lotes` : 'Todo bien'}</div>
          <div className="text-[13px] font-bold">{urgentes.length ? 'vencen pronto' : 'ninguno por vencer'}</div>
        </div>
      </div>

      <div className="mt-4 flex gap-1.5 rounded-[18px] bg-[#D8DCE8] p-1">{seg('todos', 'Todos')}{seg('hoy', 'Hoy')}{seg('prox', 'Por vencer', 1.3)}</div>

      {puedeUnir && hayQueUnir && (
        <button onClick={() => setUniendo({})} className="mt-3 block h-[50px] w-full rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Unir lotes del mismo sabor</button>
      )}

      <div className="relative mt-3">
        <input
          value={q} onChange={(e) => { setQ(e.target.value); setLimite(PAGINA) }} placeholder="Buscar lote (ej: 20)" inputMode="search"
          className="box-border h-12 w-full rounded-2xl border-2 border-lila bg-white pl-3.5 pr-14 text-base font-bold text-ink"
        />
        {q && <button aria-label="Borrar búsqueda" onClick={() => setQ('')} className="absolute right-1 top-0.5 h-11 w-11 text-xl font-extrabold text-ink2">✕</button>}
      </div>

      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 [&::-webkit-scrollbar]:hidden">
        {chip(null, 'Todos los sabores', '#4A388E')}
        {sabores.map((s) => chip(s.id, s.label, s.dark))}
      </div>

      {tab === 'prox' && urgentes.length === 0 && (
        <div className="mt-3.5 rounded-[18px] bg-ok-bg px-3.5 py-3 text-[13px] font-extrabold text-[#2F5A12]">Ningún lote vence en los próximos {diasVence} días. Estos son los más cercanos:</div>
      )}

      {lotes.isPending && !lotes.data && <div className="mt-3.5 h-40 animate-pulse rounded-card bg-[#DCD8EC]" />}
      {lotes.isError && !lotes.data && <ErrorConsulta error={lotes.error} que="los lotes" onReintentar={() => void lotes.refetch()} className="mt-3.5" />}

      {lotes.data && (
        <div className="mt-3.5 rounded-card bg-white px-3.5 py-1">
          {mostradas.map(({ l, dias, s }) => {
            const chipEstilo = l.estado === 'retirado' ? ['#ECE9F5', '#5B5280', 'Retirado'] : dias < 0 ? ['#FDE0DD', '#8C1D18', 'Vencido'] : dias <= diasVence ? ['#FDE0DD', '#8C1D18', dias === 0 ? 'Vence hoy' : `en ${dias} días`] : dias <= 30 ? ['#FFF1D6', '#7A4A00', `en ${dias} días`] : ['#E8E4F6', '#4A388E', `en ${dias} días`]
            return (
              <button key={l.id} onClick={() => setSel(l.id)} className="flex w-full items-center gap-2.5 border-0 border-t border-line bg-transparent py-3 text-left first:border-t-0">
                <div className="flex h-11 w-11 flex-none items-center justify-center rounded-[14px]" style={{ background: s?.bg }}>
                  {s && <Glifo kind={s.kind} fruit={s.fruit} leaf={s.leaf} size={30} />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-extrabold leading-[1.15]">{s?.label ?? 'Sabor'}</div>
                  <div className="text-sm font-extrabold text-brand">{l.codigo} {!esLoteNuevo(l.codigo) && <span className="text-[13px] font-bold text-[#7A7399]">Lote anterior</span>}</div>
                  <div className="text-[13px] font-bold text-ink2">Hecho {fechaLote(l.fecha_fabricacion, hoy)} · vence {fechaLote(l.fecha_vencimiento, hoy)}</div>
                </div>
                <div className="text-right">
                  <div className="font-display text-xl font-semibold leading-none">{l.cantidad}</div>
                  <div className="mb-1 text-[13px] font-bold text-ink2">hechos</div>
                  <span className="inline-block rounded-full px-2 py-0.5 text-[13px] font-extrabold" style={{ background: chipEstilo[0], color: chipEstilo[1] }}>{chipEstilo[2]}</span>
                </div>
              </button>
            )
          })}
          {mostradas.length === 0 && <div className="py-6 text-center text-sm font-bold text-ink2">No hay lotes con este filtro.</div>}
        </div>
      )}

      {tab === 'todos' && lista.length > limite && (
        <button onClick={() => setLimite((n) => n + PAGINA)} className="mt-3.5 block h-[54px] w-full rounded-[20px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Ver más lotes ({lista.length - limite})</button>
      )}

      {detalle && perfil && (
        <Detalle
          fila={detalle} hoy={hoy} dias={detalle.dias} esAdmin={perfil.rol === 'admin'} rol={perfil.rol} miId={perfil.userId}
          aportes={(aportes.data ?? []).filter((a) => a.lote_id === detalle.l.id)}
          puedeUnir={puedeUnir && detalle.l.estado === 'activo' && (lotes.data ?? []).some((o) => o.id !== detalle.l.id && o.estado === 'activo' && o.flavor_id === detalle.l.flavor_id)}
          onUnir={() => { setUniendo({ destino: detalle.l.id }); setSel(null) }}
          onClose={() => setSel(null)} aviso={aviso}
        />
      )}
      {uniendo && lotes.data && (
        <UnirLotes lotes={lotes.data} sabores={todos.map((x) => ({ id: x.id, label: x.label }))} inicial={uniendo.destino ? { destino: uniendo.destino } : undefined} onClose={() => setUniendo(null)} aviso={aviso} />
      )}
    </div>
  )
}

const HORAS_PARA_ELIMINAR = 24 // igual que en la base (eliminar_lote)

function Detalle({ fila, hoy, dias, esAdmin, rol, miId, aportes, puedeUnir, onUnir, onClose, aviso }: {
  fila: { l: Lote; s: ReturnType<typeof useSabores>['todos'][number] | undefined }; hoy: string; dias: number; esAdmin: boolean; rol: string; miId: string
  aportes: Aporte[]; puedeUnir: boolean; onUnir: () => void; onClose: () => void; aviso: (t: string) => void
}) {
  const { l, s } = fila
  const qc = useQueryClient()
  const enLinea = useEnLinea()
  const [retirando, setRetirando] = useState(false)
  const [eliminando, setEliminando] = useState(false)
  const [errEliminar, setErrEliminar] = useState<string | null>(null)
  // Eliminar de verdad (sin rastro): admin, o Producción con SUS lotes, hasta 24 h. La base vuelve a comprobarlo todo.
  const dentroDeLas24h = Date.now() - new Date(l.created_at).getTime() <= HORAS_PARA_ELIMINAR * 3600 * 1000
  const esMio = l.created_by === miId
  // Un lote con varios aportes (varias producciones de la misma mezcla) no se elimina entero: se deshace el último aporte
  const varios = aportes.length > 1
  const ultimo = varios ? aportes[aportes.length - 1] : null
  const ultimoDentro24h = !!ultimo && Date.now() - new Date(ultimo.created_at).getTime() <= HORAS_PARA_ELIMINAR * 3600 * 1000
  const puedeDeshacer = !!ultimo && l.estado === 'activo' && ultimoDentro24h && !ultimo.desde_lote && (esAdmin || (rol === 'production' && ultimo.created_by === miId))
  const [deshaciendo, setDeshaciendo] = useState(false)
  const puedeEliminar = !varios && dentroDeLas24h && (esAdmin || (rol === 'production' && esMio))
  // Helados que se quitarán del stock: los que no se habían retirado ya
  const quitar = l.estado === 'retirado' ? l.cantidad - (l.cantidad_retirada ?? 0) : l.cantidad
  const [cant, setCant] = useState(l.cantidad)
  const [motivo, setMotivo] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const valido = motivo.trim() !== '' && cant > 0 && cant <= l.cantidad && enLinea && !trabajando

  async function retirar() {
    setTrabajando(true); setError(null)
    const { error: e } = await supabase.rpc('retirar_lote', { p_id: l.id, p_cantidad: cant, p_motivo: motivo.trim() })
    setTrabajando(false)
    if (e) return setError(e.message)
    await Promise.all(['lotes', 'stock'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    aviso('Lote retirado')
    onClose()
  }

  async function deshacer() {
    setTrabajando(true); setErrEliminar(null)
    const { error: e } = await supabase.rpc('deshacer_aporte', { p_id: l.id })
    setTrabajando(false)
    if (e) return setErrEliminar(e.message)
    aviso('Aporte deshecho')
    onClose()
    void Promise.all(['lotes', 'aportes', 'stock', 'produccion-ultima', 'alertas-db'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  }

  async function eliminar() {
    setTrabajando(true); setErrEliminar(null)
    const { error: e } = await supabase.rpc('eliminar_lote', { p_id: l.id })
    setTrabajando(false)
    if (e) return setErrEliminar(e.message)
    aviso('Lote eliminado')
    onClose() // la hoja se cierra al instante; las listas se refrescan en segundo plano
    void Promise.all(['lotes', 'aportes', 'stock', 'produccion-ultima', 'proximo-lote', 'alertas-db'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  }

  const Fila = ({ k, v, borde = true }: { k: string; v: string; borde?: boolean }) => (
    <div className={`flex justify-between gap-3 py-3 text-sm font-bold ${borde ? 'border-b border-line' : ''}`}><span className="text-ink2">{k}</span><span className="text-right">{v}</span></div>
  )

  return (
    <Hoja onClose={onClose}>
      <div className="mt-4 flex items-center gap-3.5">
        <div className="flex h-[72px] w-[72px] items-center justify-center rounded-3xl" style={{ background: s?.bg }}>
          {s && <Glifo kind={s.kind} fruit={s.fruit} leaf={s.leaf} size={52} />}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="m-0 font-display text-[22px] font-semibold leading-[1.1]">{s?.label ?? 'Sabor'}</h2>
          <div className="mt-1 font-display text-base font-medium text-brand">{l.codigo}</div>
        </div>
        <Cerrar onClose={onClose} />
      </div>
      <div className="mt-3">
        <Fila k="Cantidad hecha" v={`${l.cantidad} helados`} />
        <Fila k="Fabricación" v={fechaLote(l.fecha_fabricacion, hoy)} />
        <Fila k="Vence" v={`${fechaLote(l.fecha_vencimiento, hoy)} · ${dias < 0 ? 'vencido' : dias === 0 ? 'hoy' : `en ${dias} días`}`} />
        <Fila k="Estado" v={l.estado === 'retirado' ? `Retirado (${l.cantidad_retirada} u.)` : 'Activo'} borde={false} />
        {l.estado === 'retirado' && l.motivo_retiro && <div className="mt-1 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-bold text-warn">Motivo: {l.motivo_retiro}</div>}
        {varios && (
          <div className="mt-2 rounded-[14px] bg-bg px-3 py-2.5">
            <div className="text-[13px] font-extrabold text-ink2">Producciones de esta mezcla ({aportes.length})</div>
            {aportes.map((a) => (
              <div key={a.id} className="mt-1 flex justify-between gap-2 text-[13px] font-bold"><span>{fechaLote(a.fecha, hoy)}{a.desde_lote ? ` · viene de ${a.desde_lote}` : ''}</span><span>{a.cantidad} u.</span></div>
            ))}
          </div>
        )}
        {!esLoteNuevo(l.codigo) && <div className="mt-2 rounded-[14px] bg-brand-soft px-3 py-2.5 text-[13px] font-bold text-[#3A2D70]">Lote anterior: conserva su código original. Los lotes nuevos usan el formato L001 V fecha.</div>}
      </div>

      {puedeUnir && !eliminando && !retirando && !deshaciendo && (
        <button onClick={onUnir} className="mt-2 block h-[54px] w-full rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Unir con otros lotes</button>
      )}
      {varios && puedeDeshacer && !deshaciendo && !retirando && (
        <button onClick={() => { setErrEliminar(null); setDeshaciendo(true) }} className="mt-2 block h-[54px] w-full rounded-[18px] border-2 border-[#B3261E] bg-white text-[15px] font-extrabold text-[#B3261E]">Deshacer el último aporte ({ultimo?.cantidad} u.)</button>
      )}
      {varios && !puedeDeshacer && l.estado === 'activo' && (
        <div className="mt-2 rounded-[14px] bg-bg px-3 py-2.5 text-[13px] font-bold text-ink2">Este lote reúne varias producciones: no se elimina entero. {ultimo?.desde_lote ? 'El último aporte viene de una unión y ya no se puede deshacer.' : !ultimoDentro24h ? 'Pasaron más de 24 horas desde el último aporte: ya no se puede deshacer.' : 'El último aporte lo registró otra persona.'} El admin puede retirar helados del lote.</div>
      )}
      {deshaciendo && ultimo && (
        <div className="mt-2 rounded-[18px] bg-err-bg p-3.5">
          <div className="text-sm font-extrabold text-err-dark">Deshacer el último aporte</div>
          <div className="mt-1 text-[14px] font-bold leading-[1.4] text-err-dark">Vas a quitar {ultimo.cantidad} {ultimo.cantidad === 1 ? 'helado' : 'helados'} del lote {l.codigo} (registrados el {fechaLote(ultimo.fecha, hoy)}) y del stock de Principal. El lote queda con {l.cantidad - ultimo.cantidad}. Esto no se puede deshacer.</div>
          <div className="mt-1.5 text-[13px] font-bold text-err-dark">Solo se puede mientras nadie haya vendido, enviado ni ajustado ese sabor después de ese aporte.</div>
          {!enLinea && <div className="mt-2 text-[13px] font-extrabold text-err-dark">Sin conexión: necesitas señal.</div>}
          {errEliminar && <div role="alert" className="mt-2 rounded-[12px] bg-white px-3 py-2 text-[13px] font-extrabold leading-[1.4] text-err-dark">{errEliminar}</div>}
          <div className="mt-3 flex gap-2.5">
            <button onClick={() => setDeshaciendo(false)} disabled={trabajando} className="h-12 flex-1 rounded-2xl border-2 border-[#B3261E] bg-white text-sm font-extrabold text-[#B3261E]">Volver</button>
            <button onClick={deshacer} disabled={!enLinea || trabajando} className={`h-12 flex-[1.4] rounded-2xl text-sm font-extrabold text-white ${enLinea && !trabajando ? 'bg-[#B3261E]' : 'bg-[#D9A9A4]'}`}>{trabajando ? 'Deshaciendo…' : 'Deshacer aporte'}</button>
          </div>
        </div>
      )}
      {puedeEliminar && !eliminando && !retirando && (
        <button onClick={() => { setErrEliminar(null); setEliminando(true) }} className="mt-2 block h-[54px] w-full rounded-[18px] border-2 border-[#B3261E] bg-white text-[15px] font-extrabold text-[#B3261E]">Eliminar lote</button>
      )}
      {!varios && !dentroDeLas24h && !esAdmin && rol === 'production' && esMio && (
        <div className="mt-2 rounded-[14px] bg-bg px-3 py-2.5 text-[13px] font-bold text-ink2">Pasaron más de 24 horas: ya no se puede eliminar. Pídele al admin que lo retire.</div>
      )}
      {!varios && !dentroDeLas24h && esAdmin && l.estado === 'activo' && !retirando && (
        <div className="mt-2 rounded-[14px] bg-bg px-3 py-2.5 text-[13px] font-bold text-ink2">Pasaron más de 24 horas: ya no se puede eliminar, solo retirar (queda anotado con motivo).</div>
      )}
      {eliminando && (
        <div className="mt-2 rounded-[18px] bg-err-bg p-3.5">
          <div className="text-sm font-extrabold text-err-dark">Eliminar lote</div>
          <div className="mt-1 text-[14px] font-bold leading-[1.4] text-err-dark">
            Vas a eliminar el lote {l.codigo}
            {quitar > 0 ? ` y se quitarán ${quitar} ${quitar === 1 ? 'helado' : 'helados'} del stock de Principal.` : '. Sus helados ya estaban retirados, así que no se quita nada más del stock de Principal.'} Esto no se puede deshacer.
          </div>
          <div className="mt-1.5 text-[13px] font-bold text-err-dark">No queda ningún registro de que existió. Solo se puede mientras nadie haya vendido, enviado ni ajustado ese sabor después.</div>
          {!enLinea && <div className="mt-2 text-[13px] font-extrabold text-err-dark">Sin conexión: necesitas señal para eliminar un lote.</div>}
          {errEliminar && <div role="alert" className="mt-2 rounded-[12px] bg-white px-3 py-2 text-[13px] font-extrabold leading-[1.4] text-err-dark">{errEliminar}</div>}
          <div className="mt-3 flex gap-2.5">
            <button onClick={() => setEliminando(false)} disabled={trabajando} className="h-12 flex-1 rounded-2xl border-2 border-[#B3261E] bg-white text-sm font-extrabold text-[#B3261E]">Volver</button>
            <button onClick={eliminar} disabled={!enLinea || trabajando} className={`h-12 flex-[1.4] rounded-2xl text-sm font-extrabold text-white ${enLinea && !trabajando ? 'bg-[#B3261E]' : 'bg-[#D9A9A4]'}`}>{trabajando ? 'Eliminando…' : 'Eliminar lote'}</button>
          </div>
        </div>
      )}
      {esAdmin && l.estado === 'activo' && !retirando && !eliminando && !deshaciendo && (
        <button onClick={() => setRetirando(true)} className="mt-2 block h-[54px] w-full rounded-[18px] border-2 border-[#B3261E] bg-white text-[15px] font-extrabold text-[#B3261E]">Retirar lote (solo admin)</button>
      )}
      {esAdmin && retirando && (
        <div className="mt-2 rounded-[18px] bg-err-bg p-3.5">
          <div className="text-sm font-extrabold text-err-dark">Retirar lote</div>
          <div className="mt-1 text-[13px] font-bold text-err-dark">Resta esos helados del stock de Principal y deja el ajuste anotado. El motivo es obligatorio.</div>
          <label className="mt-2.5 block text-[13px] font-extrabold text-err-dark">Cantidad a retirar (máx. {l.cantidad})</label>
          <input type="number" inputMode="numeric" min={1} max={l.cantidad} value={cant} onChange={(e) => setCant(Number(e.target.value))} className="mt-1 box-border h-12 w-full rounded-[14px] border-2 border-[#F0B7B0] bg-white px-3 text-base font-bold" />
          <label className="mt-2.5 block text-[13px] font-extrabold text-err-dark">Motivo</label>
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: se descongeló" className="mt-1 box-border h-12 w-full rounded-[14px] border-2 border-[#F0B7B0] bg-white px-3 text-base font-bold" />
          {!enLinea && <div className="mt-2 text-[13px] font-extrabold text-err-dark">Sin conexión: necesitas señal para retirar un lote.</div>}
          {error && <div className="mt-2 text-[13px] font-extrabold text-err-dark">{error}</div>}
          <div className="mt-3 flex gap-2.5">
            <button onClick={() => setRetirando(false)} className="h-12 flex-1 rounded-2xl border-2 border-[#B3261E] bg-white text-sm font-extrabold text-[#B3261E]">Cancelar</button>
            <button onClick={retirar} disabled={!valido} className={`h-12 flex-[1.4] rounded-2xl text-sm font-extrabold text-white ${valido ? 'bg-[#B3261E]' : 'bg-[#D9A9A4]'}`}>{trabajando ? 'Retirando…' : 'Retirar lote'}</button>
          </div>
        </div>
      )}
    </Hoja>
  )
}
