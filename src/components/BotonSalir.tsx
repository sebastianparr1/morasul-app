import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { useCola } from '../lib/cola'
import { Hoja } from './Hoja'

/** Cerrar sesión (todos los roles). Si hay cosas sin enviar en este celular avisa antes: la cola es del celular y se
 *  enviaría a nombre de quien entre después. */
export default function BotonSalir({ className }: { className?: string }) {
  const { salir } = useAuth()
  const { items } = useCola()
  const [aviso, setAviso] = useState(false)
  const pendientes = items.filter((i) => i.estado !== 'enviada').length

  return (
    <>
      <button onClick={() => (pendientes > 0 ? setAviso(true) : salir())} className={className ?? 'h-[52px] w-full rounded-[18px] border-2 border-lila bg-transparent text-base font-extrabold text-brand'}>
        Cerrar sesión en este celular
      </button>
      {aviso && (
        <Hoja onClose={() => setAviso(false)}>
          <h2 className="mb-0 mt-4 font-display text-2xl font-semibold">Hay cosas sin enviar</h2>
          <div className="mt-2 text-[15px] font-bold leading-[1.45] text-ink2">
            Este celular tiene {pendientes} {pendientes === 1 ? 'cosa' : 'cosas'} por sincronizar (ventas, gastos o pagos). Si cierras sesión ahora no se envían, y se enviarán a nombre de quien entre después. Mejor espera a que se envíen.
          </div>
          <button onClick={() => setAviso(false)} className="mt-5 block h-14 w-full rounded-[20px] bg-brand text-[17px] font-extrabold text-white">Esperar a que se envíen</button>
          <button onClick={() => { setAviso(false); salir() }} className="mt-2.5 block h-[52px] w-full rounded-[18px] border-2 border-err-dark bg-white text-[15px] font-extrabold text-err-dark">Cerrar sesión de todos modos</button>
        </Hoja>
      )}
    </>
  )
}
