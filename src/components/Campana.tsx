import { Link } from 'react-router-dom'
import { Icono } from './Icono'
import { useAlertas } from '../lib/datos'

// La campana está en todas las pantallas (design/Alertas.dc.html)
export default function Campana() {
  const { sinLeer } = useAlertas()
  return (
    <Link to="/alertas" aria-label="Alertas" className="relative flex h-12 w-12 flex-none items-center justify-center rounded-2xl bg-white">
      <Icono nombre="campana" color="#4A388E" />
      {sinLeer > 0 && (
        <span className="absolute -right-1 -top-1 box-border flex h-[22px] min-w-[22px] items-center justify-center rounded-[11px] bg-[#E0452B] px-[5px] text-[13px] font-extrabold text-white">
          {sinLeer}
        </span>
      )}
    </Link>
  )
}
