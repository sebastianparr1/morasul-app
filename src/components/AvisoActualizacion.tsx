import { useEffect, useState } from 'react'

const CADA = 30 * 60 * 1000 // revisar si hay versión nueva cada 30 min mientras la app está abierta

/** Registra el service worker y avisa "Hay una versión nueva, actualizar".
 *  El service worker nuevo se activa solo (skipWaiting + clientsClaim): así una app instalada con una versión vieja nunca se queda esperando a que
 *  la cierres del todo. Lo que avisamos es que la PANTALLA ABIERTA aún corre código viejo; al tocar "Actualizar" se recarga. Nunca recarga sola.
 *  La app instalada casi nunca vuelve a pedir el código: se revisa al abrirla, al volver a ella, al recuperar señal y cada 30 minutos. */
export default function AvisoActualizacion() {
  const [hayNueva, setHayNueva] = useState(false)

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    // Si al abrir no había service worker controlando la página, es la primera instalación: no hay "versión nueva" que avisar
    const habiaControlador = !!navigator.serviceWorker.controller
    const alCambiar = () => { if (habiaControlador) setHayNueva(true) }
    navigator.serviceWorker.addEventListener('controllerchange', alCambiar)

    let temporizador = 0
    let reg: ServiceWorkerRegistration | undefined
    const revisar = () => { if (navigator.onLine && reg) void reg.update().catch(() => { /* sin señal: se revisa luego */ }) }
    const alVolver = () => { if (!document.hidden) revisar() }
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((r) => {
      reg = r
      temporizador = window.setInterval(revisar, CADA)
    }).catch(() => { /* sin service worker: la app funciona igual, solo sin modo sin señal de archivos */ })
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('online', revisar)

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', alCambiar)
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('online', revisar)
      window.clearInterval(temporizador)
    }
  }, [])

  if (!hayNueva) return null
  return (
    <div role="status" className="fixed inset-x-3 top-3 z-[60] mx-auto flex max-w-[456px] items-center gap-2.5 rounded-[20px] bg-[#2B2152] px-4 py-3 text-white shadow-[0_8px_24px_rgba(43,33,82,0.35)]" style={{ marginTop: 'env(safe-area-inset-top)' }}>
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-extrabold leading-[1.2]">Hay una versión nueva</div>
        <div className="text-[13px] font-bold text-[#DAD4F0]">Actualiza para tener las últimas mejoras.</div>
      </div>
      <button onClick={() => setHayNueva(false)} className="h-11 rounded-full px-3 text-[13px] font-extrabold text-[#DAD4F0]">Después</button>
      <button onClick={() => window.location.reload()} className="h-11 rounded-full bg-white px-4 text-[14px] font-extrabold text-brand">Actualizar</button>
    </div>
  )
}
