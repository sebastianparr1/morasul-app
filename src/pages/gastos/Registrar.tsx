import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthContext'
import { encolar, reintentar, useCola, type ItemGasto } from '../../lib/cola'
import { CATEGORIAS, categoria } from '../../lib/gastos'
import { comprimirImagen } from '../../lib/imagen'
import { money, uuid } from '../../lib/formato'
import { sedesDe, type Sede } from '../../lib/permisos'
import { useEnLinea } from '../../lib/useEnLinea'
import { Hoja } from '../../components/Hoja'
import { EstadoEnvio } from '../ventas/Vender'

const seg = (a: boolean) => (a ? 'bg-brand text-white' : 'bg-transparent text-brand')

/** Registrar un gasto. Se guarda primero en el celular (con UUID y la foto) y se envía sola, igual que las ventas. */
export default function Registrar({ aviso, verResumen }: { aviso: (t: string) => void; verResumen: () => void }) {
  const { perfil } = useAuth()
  const enLinea = useEnLinea()
  const { items } = useCola()
  const sedes = sedesDe(perfil!.rol)
  const [digitos, setDigitos] = useState('')
  const [concepto, setConcepto] = useState('')
  const [cat, setCat] = useState<string | null>(null)
  const [sede, setSede] = useState<Sede>(sedes[0])
  const [origen, setOrigen] = useState<'efectivo' | 'nequi'>('efectivo')
  const [foto, setFoto] = useState<Blob | null>(null)
  const [vista, setVista] = useState<string | null>(null) // URL de la miniatura
  const [procesando, setProcesando] = useState(false)
  const [hecho, setHecho] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const archivo = useRef<HTMLInputElement>(null)
  const bloqueo = useRef(false)

  useEffect(() => {
    if (!foto) { setVista(null); return }
    const u = URL.createObjectURL(foto)
    setVista(u)
    return () => URL.revokeObjectURL(u)
  }, [foto])

  const monto = digitos === '' ? 0 : parseInt(digitos, 10)
  const ok = monto > 0 && concepto.trim() !== '' && !!cat
  const itemHecho = items.find((i): i is ItemGasto => i.id === hecho && i.tipo === 'gasto') ?? null

  const tecla = (d: string) => () => { if ((digitos + d).length > 9) return; setDigitos((x) => (x + d).replace(/^0+/, '')) }
  const teclas = [...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => ({ t: d, aria: d, f: tecla(d) })),
    { t: '000', aria: 'Tres ceros', f: tecla('000') }, { t: '0', aria: '0', f: tecla('0') }, { t: '⌫', aria: 'Borrar', f: () => setDigitos((x) => x.slice(0, -1)) }]

  async function elegirFoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setProcesando(true)
    try { setFoto(await comprimirImagen(f)) } catch { aviso('No se pudo leer la foto. Intenta de nuevo.') } finally { setProcesando(false) }
  }

  async function guardar() {
    if (!ok || !perfil || !cat || bloqueo.current) {
      return aviso(monto === 0 ? 'Escribe el monto' : concepto.trim() === '' ? 'Escribe en qué se gastó' : 'Elige una categoría')
    }
    bloqueo.current = true
    setGuardando(true)
    const id = uuid()
    await encolar({
      tipo: 'gasto', id, creado: Date.now(), estado: 'por_enviar', usuarioId: perfil.userId, usuario: perfil.nombre,
      sede, categoria: cat, concepto: concepto.trim(), monto, origen, foto,
    })
    setHecho(id)
    setGuardando(false)
    bloqueo.current = false
  }

  function nuevo() { setDigitos(''); setConcepto(''); setCat(null); setFoto(null); setHecho(null) }

  return (
    <div className="pb-[110px]">
      <div className="mt-3.5 rounded-card bg-brand p-4 text-center text-white">
        <div className="text-[13px] font-bold text-[#DAD4F0]">¿Cuánto se gastó?</div>
        <div className="mt-0.5 font-display text-[44px] font-semibold leading-[1.15]">{money(monto)}</div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {teclas.map((k) => (
          <button key={k.t} aria-label={k.aria} onClick={k.f} className="h-[52px] rounded-2xl bg-white font-display text-[22px] font-semibold text-ink">{k.t}</button>
        ))}
      </div>

      <div className="mt-[18px] text-[13px] font-extrabold text-ink2">¿En qué?</div>
      <input
        value={concepto} onChange={(e) => setConcepto(e.target.value)} placeholder="Ej: Leche para las cremas"
        className="mt-1.5 box-border h-[52px] w-full rounded-2xl border-2 border-lila bg-white px-3.5 text-base font-bold text-ink outline-none"
      />

      <input ref={archivo} type="file" accept="image/*" capture="environment" onChange={elegirFoto} className="hidden" />
      <button
        onClick={() => (foto ? setFoto(null) : archivo.current?.click())} disabled={procesando}
        className={`mt-3.5 box-border flex h-14 w-full items-center gap-3 rounded-[18px] px-3.5 text-[15px] font-extrabold ${foto ? 'border-2 border-dashed border-ok bg-ok-bg text-[#2F5A12]' : 'border-2 border-dashed border-lila bg-white text-brand'}`}
      >
        {vista
          ? <img src={vista} alt="Recibo" className="h-10 w-10 rounded-lg object-cover" />
          : <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" /></svg>}
        <span className="flex-1 text-left">{procesando ? 'Procesando foto…' : foto ? 'Foto del recibo agregada' : 'Foto del recibo'}</span>
        <span className="text-[13px] font-bold">{foto ? 'Toca para quitar' : 'Opcional'}</span>
      </button>

      <div className="mt-4 text-[13px] font-extrabold text-ink2">Categoría</div>
      <div className="mt-2 flex flex-wrap gap-2">
        {CATEGORIAS.map((c) => (
          <button key={c.id} onClick={() => setCat(c.id)} className="flex h-11 items-center gap-2 rounded-full px-3.5 text-sm font-extrabold" style={{ background: c.bg, border: `3px solid ${cat === c.id ? c.dot : 'transparent'}` }}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.dot }} />{c.label}
          </button>
        ))}
      </div>

      <div className="mt-4 flex gap-3">
        <div className="flex-1">
          <div className="text-[13px] font-extrabold text-ink2">Sede</div>
          <div className="mt-1.5 flex gap-1.5 rounded-2xl bg-[#D8DCE8] p-1">
            {(['principal', 'gacha'] as Sede[]).map((s) => (
              <button key={s} onClick={() => sedes.includes(s) && setSede(s)} disabled={!sedes.includes(s)}
                className={`h-11 flex-1 rounded-xl text-[13px] font-extrabold ${seg(sede === s)} ${sedes.includes(s) ? '' : 'opacity-40'}`}>{s === 'gacha' ? 'Gacha' : 'Principal'}</button>
            ))}
          </div>
        </div>
        <div className="flex-1">
          <div className="text-[13px] font-extrabold text-ink2">Salió de</div>
          <div className="mt-1.5 flex gap-1.5 rounded-2xl bg-[#D8DCE8] p-1">
            {(['efectivo', 'nequi'] as const).map((o) => (
              <button key={o} onClick={() => setOrigen(o)} className={`h-11 flex-1 rounded-xl text-[13px] font-extrabold ${seg(origen === o)}`}>{o === 'efectivo' ? 'Efectivo' : 'Nequi'}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-[84px] z-10 rounded-t-[28px] bg-white px-4 pb-3 pt-3.5 shadow-[0_-4px_20px_rgba(43,33,82,0.1)] lg:bottom-0 lg:left-[250px]">
        <button onClick={guardar} disabled={guardando} className={`h-[60px] w-full rounded-[20px] text-[17px] font-extrabold text-white ${ok ? 'bg-brand' : 'bg-[#B8B2D0]'}`}>
          {ok ? `Guardar ${money(monto)}` : 'Falta monto, motivo o categoría'}
        </button>
      </div>

      {itemHecho && (
        <Hoja onClose={nuevo}>
          <div className="pt-4 text-center">
            <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
            </div>
            <h2 className="mb-0 mt-3.5 font-display text-2xl font-semibold">¡Gasto guardado!</h2>
            <div className="mt-2 text-[15px] font-extrabold">{money(itemHecho.monto)} · {categoria(itemHecho.categoria).label}</div>
            <div className="mt-1 text-[13px] font-bold text-ink2">{itemHecho.concepto} · {itemHecho.sede === 'gacha' ? 'Gacha' : 'Principal'} · {itemHecho.origen === 'efectivo' ? 'Efectivo' : 'Nequi'}</div>
            <EstadoEnvio estado={itemHecho.estado} error={itemHecho.error} enLinea={enLinea} onReintentar={() => reintentar(itemHecho.id)} />
            <button onClick={nuevo} className="mt-5 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Registrar otro</button>
            <button onClick={() => { nuevo(); verResumen() }} className="mt-2.5 block h-[52px] w-full rounded-[20px] border-2 border-brand bg-white text-base font-extrabold text-brand">Ver resumen</button>
          </div>
        </Hoja>
      )}
    </div>
  )
}

