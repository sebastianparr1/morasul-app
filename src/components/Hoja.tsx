import type { ReactNode } from 'react'

/** Hoja inferior con fondo oscuro (design: "sheet") */
export function Hoja({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <>
      <button aria-label="Cerrar" onClick={onClose} className="fixed inset-0 z-20 border-0 bg-[rgba(43,33,82,0.5)]" />
      <div className="fixed bottom-0 left-0 right-0 z-30 mx-auto max-h-[92vh] max-w-[480px] overflow-y-auto rounded-t-[32px] bg-white px-5 pb-7 pt-3 shadow-[0_-8px_30px_rgba(43,33,82,0.2)]">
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
