import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { reintentar, useCola } from '../lib/cola'
import { useEnLinea } from '../lib/useEnLinea'

// Avisos de design/Estados.dc.html: sin señal, N por sincronizar, sincronizando, todo sincronizado
export default function BannerSync() {
  const enLinea = useEnLinea()
  const { items, sincronizando } = useCola()
  const pendientes = items.filter((i) => i.estado === 'por_enviar').length
  const errores = items.filter((i) => i.estado === 'error').length
  const [listo, setListo] = useState(false)
  const antes = useRef(0)

  useEffect(() => {
    if (antes.current > 0 && pendientes === 0 && errores === 0) {
      setListo(true)
      const t = window.setTimeout(() => setListo(false), 4000)
      antes.current = pendientes
      return () => window.clearTimeout(t)
    }
    antes.current = pendientes
  }, [pendientes, errores])

  return (
    <div className="flex flex-col gap-2 px-4 pt-2 empty:hidden lg:px-7">
      {!enLinea && (
        <div className="rounded-[18px] bg-warn-bg px-3.5 py-3 text-warn">
          <div className="text-[15px] font-extrabold">Sin señal</div>
          <div className="text-[13px] font-bold">Sigue trabajando. Lo que hagas se guarda y se envía cuando vuelva.</div>
        </div>
      )}
      {pendientes > 0 && (
        <div className="flex items-center justify-between rounded-[18px] bg-brand-soft px-3.5 py-3 text-[#3A2D70]">
          <div className="text-[15px] font-extrabold">{sincronizando ? 'Sincronizando…' : `${pendientes} por sincronizar`}</div>
          <div className="text-[13px] font-bold">{enLinea ? (sincronizando ? '' : 'Enviando en un momento') : 'Esperando señal'}</div>
        </div>
      )}
      {errores > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-[18px] bg-err-bg px-3.5 py-3 text-err-dark">
          <Link to="/ventas" className="text-[15px] font-extrabold text-err-dark no-underline">{errores} no se pudo enviar</Link>
          <button onClick={() => reintentar()} className="h-11 rounded-full bg-err-dark px-4 text-[13px] font-extrabold text-white">Reintentar</button>
        </div>
      )}
      {listo && pendientes === 0 && errores === 0 && (
        <div className="rounded-[18px] bg-ok-bg px-3.5 py-3 text-[15px] font-extrabold text-[#2F5A12]">Todo sincronizado</div>
      )}
    </div>
  )
}
