import { useEffect, useState, type ReactNode } from 'react'

/** Cuánto tapa el teclado del celular (si está abierto) y cuánto alto visible queda. En el iPhone el teclado NO achica la pantalla:
 *  se tapa lo de abajo. Con esto la hoja sube y queda entera encima del teclado, con sus botones a la vista. */
function useTeclado() {
  const [t, setT] = useState({ abajo: 0, alto: 0 })
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const medir = () => {
      const abajo = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
      setT(abajo > 80 ? { abajo, alto: Math.round(vv.height) } : { abajo: 0, alto: 0 }) // menos de 80 px no es un teclado (barra del navegador)
    }
    medir()
    vv.addEventListener('resize', medir); vv.addEventListener('scroll', medir)
    return () => { vv.removeEventListener('resize', medir); vv.removeEventListener('scroll', medir) }
  }, [])
  return t
}

/** Hoja inferior con fondo oscuro (design: "sheet") */
export function Hoja({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const teclado = useTeclado()
  return (
    <>
      <button aria-label="Cerrar" onClick={onClose} className="fixed inset-0 z-20 border-0 bg-[rgba(43,33,82,0.5)]" />
      <div
        className="fixed bottom-0 left-0 right-0 z-30 mx-auto max-h-[92vh] max-w-[480px] overflow-y-auto rounded-t-[32px] bg-white px-5 pb-7 pt-3 shadow-[0_-8px_30px_rgba(43,33,82,0.2)]"
        style={teclado.abajo ? { bottom: teclado.abajo, maxHeight: Math.round(teclado.alto * 0.96) } : undefined}
      >
        <div className="mx-auto h-[5px] w-11 rounded-[3px] bg-[#D4D0E4]" />
        {children}
      </div>
    </>
  )
}

export const Cerrar = ({ onClose }: { onClose: () => void }) => (
  <button aria-label="Cerrar" onClick={onClose} className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-bg">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2B2152" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
  </button>
)
