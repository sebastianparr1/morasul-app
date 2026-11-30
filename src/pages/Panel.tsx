import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import type { Seccion } from '../lib/permisos'
import { useAlertas, usePanel, type TarjetaSabor } from '../lib/datos'
import Campana from '../components/Campana'
import Estado from '../components/Estado'
import Glifo from '../components/Glifo'
import { Hoja, Cerrar } from '../components/Hoja'

const AL: Record<string, { bg: string; fg: string; d: string }> = {
  stockP: { bg: '#FFF1D6', fg: '#7A4A00', d: 'M12 3 2.5 20h19L12 3ZM12 10v4M12 17h.01' },
  stockG: { bg: '#FFF1D6', fg: '#7A4A00', d: 'M12 3 2.5 20h19L12 3ZM12 10v4M12 17h.01' },
  venc: { bg: '#FDE0DD', fg: '#8C1D18', d: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2' },
  pedido: { bg: '#D6F0E8', fg: '#1F6B55', d: 'M12 5v14M5 12h14' },
  envio: { bg: '#E8E4F6', fg: '#4A388E', d: 'M3 7h11v9H3zM14 10h4l3 3v3h-7' },
  conteo: { bg: '#DCCBF2', fg: '#4B1F8A', d: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3' },
  diferencia: { bg: '#FFF1D6', fg: '#7A4A00', d: 'M12 3 2.5 20h19L12 3ZM12 10v4M12 17h.01' },
  envioAdmin: { bg: '#E8E4F6', fg: '#4A388E', d: 'M3 7h11v9H3zM14 10h4l3 3v3h-7' },
  parcial: { bg: '#D6F0E8', fg: '#1F6B55', d: 'M12 5v14M5 12h14' },
}

let UMBRAL = 5 // se actualiza desde configuracion en cada render del Panel
const bajo = (n: number) => (n <= UMBRAL ? '#A13B00' : '#2B2152')
const pill = 'inline-flex items-center gap-1 rounded-full px-2.5 py-[3px] text-[13px] font-extrabold'

function Tipo({ t }: { t: TarjetaSabor }) {
  const agua = t.sabor.tipo === 'Agua'
  return (
    <span className={pill + ' text-white'} style={{ background: t.sabor.dark }}>
      {agua ? (
        <svg width="10" height="12" viewBox="0 0 10 12" aria-hidden><path d="M5 0C5 0 0 5.5 0 8a5 5 0 0 0 10 0C10 5.5 5 0 5 0Z" fill="#FFFFFF" /></svg>
      ) : (
        <svg width="11" height="12" viewBox="0 0 11 12" aria-hidden><path d="M5.5 0C3 0 2 2 2 3.5C0.8 4 0.5 5 1 6h9c.5-1 .2-2-1-2.500C9 2 8 0 5.5 0ZM1.500 7 5.500 12 9.500 7Z" fill="#FFFFFF" /></svg>
      )}
      {t.sabor.tipo}
    </span>
  )
}

export default function Panel() {
  const { perfil } = useAuth()
  const nav = useNavigate()
  const p = usePanel()
  UMBRAL = p.umbralBajo
  const { alertas: todas, leidas } = useAlertas()
  // Las alertas de la base (diferencias, pedidos incompletos) salen en el Panel solo mientras no se hayan leído
  const alertas = todas.filter((a) => a.clave !== 'deuda' && (!a.id.startsWith('db|') || !leidas.has(a.id)))
  const [sel, setSel] = useState<string | null>(null)
  const [todo, setTodo] = useState(false)
  const t = p.tarjetas.find((x) => x.sabor.id === sel) ?? null
  const cerrar = () => { setSel(null); setTodo(false) }
  const ve = (s: Seccion) => !!perfil?.permitidas.has(s)

  return (
    <div>
      <div className="flex items-center gap-3">
        <img src="/logo.png" alt="Morasul Cream" className="h-12 w-12 rounded-[14px]" />
        <div className="flex-1">
          <div className="text-[13px] font-bold text-ink2">Hola, {perfil?.nombre}</div>
          <h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Panel</h1>
        </div>
<Estado />
        <Campana />
      </div>

      {p.error && (
        <div className="mt-4 rounded-[18px] bg-err-bg px-3.5 py-3 text-sm font-extrabold text-err-dark">
          No se pudieron cargar los datos. Revisa tu conexión e intenta de nuevo.
        </div>
      )}

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-card bg-brand p-4 text-white">
          <div className="text-[13px] font-bold text-[#DAD4F0]">Principal hoy</div>
          <div className="mt-1 font-display text-[38px] font-semibold leading-[1.1]">{p.hoyP}</div>
          <div className="text-[13px] font-bold text-[#DAD4F0]">unidades vendidas</div>
        </div>
        <div className="rounded-card bg-lila p-4">
          <div className="text-[13px] font-bold text-[#3B3066]">Gacha hoy</div>
          <div className="mt-1 font-display text-[38px] font-semibold leading-[1.1]">{p.hoyG}</div>
          <div className="text-[13px] font-bold text-[#3B3066]">unidades vendidas</div>
        </div>
        <div className="hidden lg:contents">
          <Resumen titulo="Sabor del día" t={p.saborDia} unidad="hoy" bg="#FFFFFF" fg="#5B5280" vacio="Aún sin ventas" campo="hoy" />
          <Resumen titulo="Más vendido del mes" t={p.masVendido} unidad="" bg="#FBDDE2" fg="#6B2A38" vacio="Sin ventas" campo="mes" />
        </div>
      </div>

      <div className="-mx-4 mt-3 flex gap-3 overflow-x-auto px-4 lg:hidden [&::-webkit-scrollbar]:hidden">
        <Resumen movil titulo="Sabor del día" t={p.saborDia} unidad="hoy" bg="#FFFFFF" fg="#5B5280" vacio="Aún sin ventas" campo="hoy" />
        <Resumen movil titulo="Más vendido del mes" t={p.masVendido} unidad="" bg="#FBDDE2" fg="#6B2A38" vacio="Sin ventas" campo="mes" />
        <Resumen movil titulo="Menos vendido del mes" t={p.menosVendido} unidad="" bg="#EEF3BE" fg="#4A5A0C" vacio="Sin ventas" campo="mes" ancho={170} />
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-[18px]">
        <div className="lg:order-1">
          <div className="mt-6 flex items-baseline justify-between">
            <h2 className="m-0 font-display text-[21px] font-semibold">Sabores</h2>
            <span className="text-[13px] font-bold text-ink2">Toca uno para ver el detalle</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {p.cargando && p.tarjetas.length === 0 && Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="min-h-[164px] animate-pulse rounded-card bg-[#DCD8EC]" />
            ))}
            {p.tarjetas.map((x) => (
              <button
                key={x.sabor.id} onClick={() => setSel(x.sabor.id)}
                className="relative flex min-h-[164px] flex-col justify-between overflow-hidden rounded-card border-0 p-3.5 pb-[22px] text-left text-ink"
                style={{ background: x.sabor.bg }}
              >
                <div className="flex w-full items-start justify-between">
                  <Glifo kind={x.sabor.kind} fruit={x.sabor.fruit} leaf={x.sabor.leaf} size={52} />
                  <div className="flex flex-col items-end gap-1">
                    <Tipo t={x} />
                    {x.bajo && <span className={pill + ' bg-warn-bg text-warn'}>Bajo</span>}
                  </div>
                </div>
                <div>
                  <div className="mt-2.5 font-display text-base font-semibold leading-[1.15]">{x.sabor.label}</div>
                  <div className="mt-2 flex gap-3.5">
                    <div><div className="text-[13px] font-bold text-[#4B4272]">Principal</div><div className="font-display text-xl font-semibold" style={{ color: bajo(x.principal) }}>{x.principal}</div></div>
                    <div><div className="text-[13px] font-bold text-[#4B4272]">Gacha</div><div className="font-display text-xl font-semibold" style={{ color: bajo(x.gacha) }}>{x.gacha}</div>{x.enCamino > 0 && <div className="text-[13px] font-extrabold text-brand">+{x.enCamino} en camino</div>}</div>
                  </div>
                </div>
                {x.sabor.tipo === 'Agua' && (
                  <svg viewBox="0 0 200 10" preserveAspectRatio="none" aria-hidden className="absolute bottom-0 left-0 h-2.5 w-full">
                    <path d="M0 5 Q10 0 20 5 T40 5 T60 5 T80 5 T100 5 T120 5 T140 5 T160 5 T180 5 T200 5 V10 H0Z" fill={x.sabor.dark} opacity="0.55" />
                  </svg>
                )}
              </button>
            ))}
            <button onClick={() => { setTodo(true); setSel(null) }} className="flex min-h-[152px] flex-col justify-between rounded-card border-0 bg-brand p-3.5 text-left text-white">
              <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-white/[0.16]">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></svg>
              </div>
              <div>
                <div className="font-display text-lg font-semibold">Ver todo</div>
                <div className="mt-0.5 text-[13px] font-bold text-[#DAD4F0]">{p.tarjetas.length} sabores, ambas sedes</div>
              </div>
            </button>
          </div>
        </div>

        <div className="lg:order-2">
          {alertas.length > 0 && <h2 className="mb-0 mt-6 font-display text-[21px] font-semibold lg:mt-6">Alertas</h2>}
          {alertas.map((a) => {
            const c = AL[a.clave]
            const cuerpo = (
              <>
                <div className="flex items-center gap-2 text-sm font-extrabold" style={{ color: c.fg }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={c.fg} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={c.d} /></svg>
                  <span className="flex-1">{a.titulo}</span>
                  {a.ruta && <span className="text-[13px]">{a.ir} ›</span>}
                </div>
                {a.texto && <div className="mt-1 text-[13px] font-bold" style={{ color: c.fg }}>{a.texto}</div>}
                {a.chips.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {a.chips.map((ch) => <span key={ch} className="rounded-full bg-white px-[11px] py-[5px] text-[13px] font-extrabold" style={{ color: c.fg }}>{ch}</span>)}
                  </div>
                )}
              </>
            )
            const cls = 'mt-3 block rounded-[20px] p-3.5 no-underline'
            return a.ruta
              ? <Link key={a.id} to={a.ruta} className={cls} style={{ background: c.bg }}>{cuerpo}</Link>
              : <div key={a.id} className={cls} style={{ background: c.bg }}>{cuerpo}</div>
          })}
        </div>
      </div>

      {t && (
        <Hoja onClose={cerrar}>
          <div className="mt-4 flex items-center gap-3.5">
            <div className="flex h-[72px] w-[72px] items-center justify-center rounded-3xl" style={{ background: t.sabor.bg }}>
              <Glifo kind={t.sabor.kind} fruit={t.sabor.fruit} leaf={t.sabor.leaf} size={52} />
            </div>
            <div className="flex-1">
              <h2 className="m-0 font-display text-2xl font-semibold leading-[1.1]">{t.sabor.label}</h2>
              <span className={pill + ' mt-1.5 text-white'} style={{ background: t.sabor.dark }}>{t.sabor.tipo}</span>
            </div>
            <Cerrar onClose={cerrar} />
          </div>
          <div className="mt-[18px] grid grid-cols-3 gap-2.5">
            <Cifra titulo="Principal" valor={t.principal} bg={t.sabor.bg} color={bajo(t.principal)} />
            <Cifra titulo="Gacha" valor={t.gacha} bg={t.sabor.bg} color={bajo(t.gacha)} />
            <Cifra titulo="Total" valor={t.total} bg="#E8ECF2" color="#2B2152" />
          </div>
          {t.bajo && <div className="mt-3 rounded-[14px] bg-warn-bg px-3 py-2.5 text-[13px] font-extrabold text-warn">Quedan pocas unidades en una sede. Toca producir o enviar.</div>}
          <div className="mt-2">
            {t.enCamino > 0 && <Fila k="En camino a Gacha" v={t.enCamino} borde />}
            <Fila k="Vendidos hoy" v={t.hoy} borde />
            <Fila k="Vendidos este mes" v={t.mes} borde />
            <Fila k="Última producción" v={t.ultima} />
          </div>
          {(ve('ventas') || ve('produccion')) && (
            <div className="mt-2 flex gap-2.5">
              {ve('ventas') && <button onClick={() => nav('/ventas')} className="h-[52px] flex-1 rounded-[18px] bg-brand text-[15px] font-extrabold text-white">Registrar venta</button>}
              {ve('produccion') && <button onClick={() => nav('/produccion')} className="h-[52px] flex-1 rounded-[18px] border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Ver lotes</button>}
            </div>
          )}
        </Hoja>
      )}

      {todo && (
        <Hoja onClose={cerrar}>
          <div className="mt-3.5 flex items-center justify-between">
            <h2 className="m-0 font-display text-[22px] font-semibold">Todos los sabores</h2>
            <Cerrar onClose={cerrar} />
          </div>
          <div className="flex py-2 text-[13px] font-extrabold text-ink2"><span className="flex-1">Sabor</span><span className="w-[70px] text-right">Principal</span><span className="w-14 text-right">Gacha</span></div>
          <div>
            {p.tarjetas.map((x) => (
              <div key={x.sabor.id} className="flex items-center gap-2.5 border-t border-line py-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-[14px]" style={{ background: x.sabor.bg }}>
                  <Glifo kind={x.sabor.kind} fruit={x.sabor.fruit} leaf={x.sabor.leaf} size={30} />
                </div>
                <div className="flex-1 text-sm font-extrabold leading-[1.15]">{x.sabor.label}</div>
                <span className="w-[70px] text-right font-display text-lg font-semibold" style={{ color: bajo(x.principal) }}>{x.principal}</span>
                <span className="w-14 text-right font-display text-lg font-semibold" style={{ color: bajo(x.gacha) }}>{x.gacha}</span>
              </div>
            ))}
          </div>
          <div className="flex border-t-2 border-ink pt-3 text-sm font-extrabold"><span className="flex-1">Total</span><span className="w-[70px] text-right">{p.totalP}</span><span className="w-14 text-right">{p.totalG}</span></div>
        </Hoja>
      )}
    </div>
  )
}

function Resumen({ titulo, t, unidad, bg, fg, vacio, campo, movil, ancho = 150 }: {
  titulo: string; t: TarjetaSabor | null; unidad: string; bg: string; fg: string; vacio: string; campo: 'hoy' | 'mes'; movil?: boolean; ancho?: number
}) {
  const n = t ? t[campo] : 0
  return (
    <div className={movil ? 'flex-none rounded-[20px] p-3.5' : 'rounded-card p-4'} style={{ background: bg, minWidth: movil ? ancho : undefined }}>
      <div className="text-[13px] font-bold" style={{ color: fg }}>{titulo}</div>
      <div className={`mt-1 font-display font-medium ${movil ? 'text-[17px]' : 'text-[22px]'}`}>{t ? t.sabor.etiquetaCorta : '—'}</div>
      <div className="text-[13px] font-extrabold" style={{ color: fg }}>{t ? `${n} ${n === 1 ? 'unidad' : 'unidades'}${unidad ? ' ' + unidad : ''}` : vacio}</div>
    </div>
  )
}

const Cifra = ({ titulo, valor, bg, color }: { titulo: string; valor: number; bg: string; color: string }) => (
  <div className="rounded-[18px] p-3" style={{ background: bg }}>
    <div className="text-[13px] font-bold text-[#4B4272]">{titulo}</div>
    <div className="font-display text-[30px] font-semibold leading-[1.1]" style={{ color }}>{valor}</div>
  </div>
)

const Fila = ({ k, v, borde }: { k: string; v: string | number; borde?: boolean }) => (
  <div className={`flex justify-between py-3 text-sm font-bold ${borde ? 'border-b border-line' : ''}`}><span className="text-ink2">{k}</span><span>{v}</span></div>
)
