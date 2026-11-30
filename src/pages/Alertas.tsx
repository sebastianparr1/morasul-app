import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAlertas, type TipoAlerta } from '../lib/datos'

const T: Record<TipoAlerta, { bg: string; fg: string; bar: string; d: string }> = {
  stock: { bg: '#FDE0DD', fg: '#8C1D18', bar: '#E0452B', d: 'M12 3 2 21h20L12 3ZM12 10v5M12 18h.01' },
  venc: { bg: '#FFF1D6', fg: '#7A4A00', bar: '#E09A2B', d: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2' },
  envio: { bg: '#E8E4F6', fg: '#4A388E', bar: '#4A388E', d: 'M3 7h11v9H3zM14 10h4l3 3v3h-7' },
  pedido: { bg: '#D6F0E8', fg: '#1F6B55', bar: '#2F9E7E', d: 'M12 5v14M5 12h14' },
  conteo: { bg: '#DCCBF2', fg: '#4B1F8A', bar: '#6A2FB8', d: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3' },
  diferencia: { bg: '#FFF1D6', fg: '#7A4A00', bar: '#E09A2B', d: 'M12 3 2 21h20L12 3ZM12 10v5M12 18h.01' },
  deuda: { bg: '#FFF1A0', fg: '#7A5A00', bar: '#B8860B', d: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2' },
  parcial: { bg: '#D6F0E8', fg: '#1F6B55', bar: '#2F9E7E', d: 'M12 5v14M5 12h14' },
}

export default function Alertas() {
  const nav = useNavigate()
  const { alertas, leidas, sinLeer, marcar, marcarTodas } = useAlertas()
  const [filtro, setFiltro] = useState<'todas' | 'nuevas'>('todas')
  const lista = filtro === 'nuevas' ? alertas.filter((a) => !leidas.has(a.id)) : alertas
  const chip = (f: typeof filtro, t: string) => (
    <button onClick={() => setFiltro(f)} className={`h-11 rounded-full px-4 text-sm font-extrabold ${filtro === f ? 'bg-brand text-white' : 'bg-white text-brand'}`}>{t}</button>
  )

  return (
    <div>
      <div className="flex items-center gap-3">
        <button onClick={() => nav(-1)} aria-label="Volver" className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4A388E" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <div className="flex-1">
          <h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">Alertas</h1>
          <div className="text-sm font-bold text-ink2">{sinLeer === 0 ? 'Todo leído' : `${sinLeer} sin leer`}</div>
        </div>
      </div>

      <div className="mt-3.5 flex items-center gap-2">
        {chip('todas', 'Todas')}
        {chip('nuevas', 'Sin leer')}
        <div className="flex-1" />
        {sinLeer > 0 && <button onClick={marcarTodas} className="h-11 px-1 text-sm font-extrabold text-brand">Marcar leídas</button>}
      </div>

      {lista.map((a) => {
        const t = T[a.tipo]
        const sinLeerEsta = !leidas.has(a.id)
        return (
          <button
            key={a.id}
            onClick={() => { marcar(a.id); if (a.ruta) nav(a.ruta) }}
            className="mt-2.5 flex w-full gap-3 rounded-[22px] bg-white p-3.5 text-left"
            style={{ borderLeft: `6px solid ${t.bar}` }}
          >
            <div className="flex h-11 w-11 flex-none items-center justify-center rounded-[14px]" style={{ background: t.bg }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={t.fg} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={t.d} /></svg>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex justify-between gap-2">
                <div className="text-base font-extrabold leading-[1.2]">{a.titulo}</div>
                <div className="mt-[5px] h-2.5 w-2.5 flex-none rounded-full" style={{ background: sinLeerEsta ? '#E0452B' : 'transparent' }} />
              </div>
              <div className="mt-0.5 text-sm font-bold leading-[1.35] text-ink2">{a.chips.length ? a.chips.join(', ') : a.texto}</div>
              <div className="mt-1.5 flex justify-between text-[13px] font-extrabold">
                <span className="text-[#7A7399]">{a.cuando}</span>
                {a.ruta && <span className="text-brand">{a.ir} ›</span>}
              </div>
            </div>
          </button>
        )
      })}

      {lista.length === 0 && (
        <div className="mt-3.5 rounded-card bg-white px-5 py-9 text-center">
          <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-ok-bg">
            <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#2E7D1E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7.5" /></svg>
          </div>
          <div className="mt-3 font-display text-[22px] font-semibold">Todo en orden</div>
          <div className="mt-1 text-[15px] font-bold text-ink2">No tienes alertas pendientes.</div>
        </div>
      )}

      <div className="mt-4 rounded-[18px] bg-brand-soft px-3.5 py-3 text-sm font-bold leading-[1.4] text-[#3A2D70]">
        Próximamente: avisos directo al celular, aunque la web esté cerrada.
      </div>
    </div>
  )
}
