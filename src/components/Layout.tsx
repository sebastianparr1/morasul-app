import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { NAV_BASE, MAS, type Seccion } from '../lib/permisos'
import { Icono, NOMBRE_NAV } from './Icono'
import BannerSync from './BannerSync'
import BotonSalir from './BotonSalir'
import PantallaSegura from './PantallaSegura'

const RUTA = (s: string) => (s === 'panel' ? '/' : `/${s}`)

export default function Layout() {
  const { perfil } = useAuth()
  const loc = useLocation()
  if (!perfil) return null

  const base = NAV_BASE[perfil.rol].filter((s) => perfil.permitidas.has(s))
  const mas = MAS[perfil.rol].filter((s) => perfil.permitidas.has(s))
  const enMas = mas.some((s) => loc.pathname.startsWith(`/${s}`)) || loc.pathname === '/mas'

  // Menú lateral (pantallas anchas): todas las secciones permitidas
  const lateral: Seccion[] = [...base, ...mas]

  return (
    <div className="flex h-full bg-bg">
      {/* Lateral ≥1024 px */}
      <aside className="hidden w-[250px] flex-none flex-col bg-white px-3.5 py-5 lg:flex">
        <div className="flex items-center gap-2.5 px-1.5">
          <img src="/logo.png" alt="Morasul Cream" className="h-11 w-11 rounded-xl" />
          <div className="font-display text-[19px] font-semibold leading-[1.1]">Morasul Cream</div>
        </div>
        <div className="mt-[18px] min-h-0 flex-1 overflow-y-auto">
          {lateral.map((s) => (
            <NavLink
              key={s} to={RUTA(s)} end={s === 'panel'}
              className={({ isActive }) => `mb-0.5 flex h-11 items-center gap-3 rounded-[14px] px-3 text-[15px] font-extrabold no-underline ${isActive ? 'bg-brand-soft text-brand' : 'text-ink2'}`}
            >
              <Icono nombre={s} size={22} />
              {NOMBRE_NAV[s] ?? s.charAt(0).toUpperCase() + s.slice(1)}
            </NavLink>
          ))}
        </div>
        <div className="mt-3 flex-none rounded-2xl bg-bg p-3 text-sm font-extrabold">
          {perfil.nombre}
          <div className="text-[13px] font-bold text-ink2">{perfil.rol === 'admin' ? 'Administrador' : ''}</div>
        </div>
        <div className="mt-2.5 flex-none"><BotonSalir className="h-11 w-full rounded-[14px] border-2 border-lila bg-transparent text-sm font-extrabold text-brand" /></div>
      </aside>

      <div className="relative flex min-w-0 flex-1 flex-col">
        <BannerSync />
        <main className="flex-1 overflow-y-auto px-4 pb-[104px] pt-5 lg:px-7 lg:pb-8 lg:pt-6">
          <div className="mx-auto max-w-[1100px]"><PantallaSegura key={loc.pathname} nombre={loc.pathname}><Outlet /></PantallaSegura></div>
        </main>

        {/* Barra de abajo (móvil) */}
        <nav
          className="fixed bottom-0 left-0 right-0 z-10 flex h-[84px] items-start justify-around rounded-t-[28px] bg-white px-2 pt-2.5 shadow-[0_-4px_20px_rgba(43,33,82,0.08)] lg:hidden"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          {[...base, 'mas' as const].map((s) => {
            const activo = s === 'mas' ? enMas : s === 'panel' ? loc.pathname === '/' : loc.pathname.startsWith(`/${s}`)
            return (
              <NavLink
                key={s} to={s === 'mas' ? '/mas' : RUTA(s)}
                className={`flex min-w-[64px] flex-col items-center gap-1 text-[13px] font-extrabold no-underline ${activo ? 'text-brand' : 'text-ink2'}`}
              >
                <span className={`flex rounded-full px-[18px] py-1.5 ${activo ? 'bg-brand-soft' : ''}`}><Icono nombre={s} /></span>
                {NOMBRE_NAV[s]}
              </NavLink>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
