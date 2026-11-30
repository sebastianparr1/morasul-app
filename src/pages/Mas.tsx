import { useState } from 'react'
import { Link } from 'react-router-dom'
import CambiarMiClave from '../components/CambiarMiClave'
import { useAuth } from '../auth/AuthContext'
import { MAS, ROL_TEXTO } from '../lib/permisos'
import { CATALOGO, Icono } from '../components/Icono'
import Campana from '../components/Campana'

export default function Mas() {
  const { perfil, salir } = useAuth()
  const [clave, setClave] = useState(false)
  if (!perfil) return null
  const items = MAS[perfil.rol].filter((s) => perfil.permitidas.has(s))

  return (
    <div>
      <div className="flex items-center gap-3">
        <div className="flex h-[52px] w-[52px] items-center justify-center rounded-[18px] bg-brand font-display text-[22px] font-semibold text-white">
          {perfil.nombre.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-display text-[22px] font-semibold leading-[1.1]">{perfil.nombre}</div>
          <div className="text-sm font-bold text-ink2">{ROL_TEXTO[perfil.rol]}</div>
        </div>
        <Campana />
      </div>

      {items.length > 0 ? (
        <>
          <h2 className="mt-5 font-display text-xl font-semibold">Más opciones</h2>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            {items.map((s) => {
              const c = CATALOGO[s]!
              return (
                <Link key={s} to={`/${s}`} className="relative box-border flex min-h-[112px] flex-col justify-between rounded-[22px] bg-white p-3.5 no-underline text-ink">
                  <div className="flex h-11 w-11 items-center justify-center rounded-[14px]" style={{ background: c.bg }}>
                    <Icono nombre={s} color={c.fg} />
                  </div>
                  <div>
                    <div className="text-base font-extrabold">{c.titulo}</div>
                    <div className="text-[13px] font-bold leading-[1.3] text-ink2">{c.sub}</div>
                  </div>
                </Link>
              )
            })}
          </div>
        </>
      ) : (
        <div className="mt-5 rounded-card bg-white px-[18px] py-6 text-center text-[15px] font-bold leading-normal text-ink2">
          Por ahora tu usuario solo ve el Panel. Si necesitas algo más, pídeselo a Sebastián.
        </div>
      )}

      <button onClick={() => setClave(true)} className="mt-5 h-[52px] w-full rounded-[18px] bg-white text-base font-extrabold text-brand">Cambiar mi contraseña</button>
      {clave && <CambiarMiClave onClose={() => setClave(false)} />}

      <button onClick={salir} className="mt-3 h-[52px] w-full rounded-[18px] border-2 border-lila bg-transparent text-base font-extrabold text-brand">
        Cerrar sesión en este celular
      </button>
    </div>
  )
}
