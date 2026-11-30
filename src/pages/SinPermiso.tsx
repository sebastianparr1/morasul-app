import { useNavigate } from 'react-router-dom'
import { Icono } from '../components/Icono'

export default function SinPermiso() {
  const nav = useNavigate()
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-7 text-center">
      <div className="flex h-[120px] w-[120px] items-center justify-center rounded-[40px] bg-brand-soft">
        <Icono nombre="candado" size={56} color="#4A388E" />
      </div>
      <h1 className="mt-6 font-display text-[28px] font-semibold leading-[1.15]">Esta sección no está disponible para ti</h1>
      <p className="mt-2.5 text-base font-bold leading-normal text-ink2">
        Tu usuario no tiene permiso para entrar aquí. Si lo necesitas, pídele a Sebastián que lo active.
      </p>
      <button onClick={() => nav('/')} className="mt-7 h-14 w-full max-w-[420px] rounded-[18px] bg-brand text-[17px] font-extrabold text-white">
        Volver al Panel
      </button>
    </div>
  )
}
