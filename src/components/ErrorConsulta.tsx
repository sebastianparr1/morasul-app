import { detalleError, esErrorDeRed } from '../lib/errores'

/** Estado de error de una consulta. Distingue "sin señal" (de verdad) de un error de la base o de la consulta, y siempre deja Reintentar. */
export default function ErrorConsulta({ error, que, onReintentar, className = 'mt-3.5' }: { error: unknown; que: string; onReintentar: () => void; className?: string }) {
  const red = esErrorDeRed(error)
  return (
    <div role="alert" className={`${className} rounded-[18px] px-3.5 py-3 ${red ? 'bg-warn-bg text-warn' : 'bg-err-bg text-err-dark'}`}>
      <div className="text-sm font-extrabold">{red ? `Sin conexión: no se pudo cargar ${que}.` : `No se pudo cargar ${que}.`}</div>
      <div className="mt-0.5 text-[13px] font-bold leading-[1.4]">
        {red ? 'Revisa tu señal. Se vuelve a intentar solo cuando regrese; también puedes tocar Reintentar.' : detalleError(error)}
      </div>
      <button onClick={onReintentar} className="mt-2 h-11 rounded-full bg-brand px-5 text-[13px] font-extrabold text-white">Reintentar</button>
    </div>
  )
}
