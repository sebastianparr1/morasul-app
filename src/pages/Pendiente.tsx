import { CATALOGO, NOMBRE_NAV } from '../components/Icono'
import type { Seccion } from '../lib/permisos'
import Campana from '../components/Campana'
import { useAuth } from '../auth/AuthContext'

// Marcador de las pantallas que se construyen en fases siguientes.
export default function Pendiente({ seccion, fase }: { seccion: Seccion; fase: number }) {
  const { perfil } = useAuth()
  const titulo = CATALOGO[seccion]?.titulo ?? NOMBRE_NAV[seccion] ?? seccion
  return (
    <div>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <div className="text-[13px] font-bold text-ink2">Hola, {perfil?.nombre}</div>
          <h1 className="m-0 font-display text-[26px] font-semibold leading-[1.1]">{titulo}</h1>
        </div>
        <Campana />
      </div>
      <div className="mt-5 rounded-card bg-white px-5 py-8 text-center text-[15px] font-bold leading-normal text-ink2">
        Esta pantalla se construye en la Fase {fase}.
      </div>
    </div>
  )
}
