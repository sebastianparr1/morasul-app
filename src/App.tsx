import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import Ventas from './pages/Ventas'
import Produccion from './pages/Produccion'
import Envios from './pages/Envios'
import Pedidos from './pages/Pedidos'
import Gastos from './pages/Gastos'
import Deudas from './pages/Deudas'
import Conteo from './pages/Conteo'
import Recaudo from './pages/Recaudo'
import Metricas from './pages/Metricas'
import Salarios from './pages/Salarios'
import Informes from './pages/Informes'
import Historial from './pages/Historial'
import Usuarios from './pages/Usuarios'
import Panel from './pages/Panel'
import Alertas from './pages/Alertas'
import Mas from './pages/Mas'
import Pendiente from './pages/Pendiente'
import SinPermiso from './pages/SinPermiso'
import type { Seccion } from './lib/permisos'

// Pantallas futuras: sección → fase en que se construye (docs/05-fases.md)
const FUTURAS: [Seccion, number][] = [
]

function Protegida({ seccion, fase }: { seccion: Seccion; fase: number }) {
  const { perfil } = useAuth()
  if (!perfil?.permitidas.has(seccion)) return <SinPermiso />
  return <Pendiente seccion={seccion} fase={fase} />
}

export default function App() {
  const { cargando, session, perfil, error, salir } = useAuth()

  if (cargando) return <div className="flex h-full items-center justify-center font-display text-xl text-ink2">Cargando…</div>
  if (!session) return <Login />
  if (!perfil) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 px-7 text-center">
        <div className="font-display text-xl">{error ?? 'Cargando tu perfil…'}</div>
        {error && <button onClick={salir} className="h-12 rounded-2xl bg-brand px-6 font-extrabold text-white">Volver a entrar</button>}
      </div>
    )
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          {FUTURAS.map(([s, fase]) => (
            <Route key={s} path={s === 'panel' ? '/' : `/${s}`} element={<Protegida seccion={s} fase={fase} />} />
          ))}
          <Route path="/" element={<Panel />} />
          <Route path="/ventas" element={perfil.permitidas.has('ventas') ? <Ventas /> : <SinPermiso />} />
          <Route path="/produccion" element={perfil.permitidas.has('produccion') ? <Produccion /> : <SinPermiso />} />
          <Route path="/envios" element={perfil.permitidas.has('envios') ? <Envios /> : <SinPermiso />} />
          <Route path="/pedidos" element={perfil.permitidas.has('pedidos') || perfil.permitidas.has('pedir') ? <Pedidos /> : <SinPermiso />} />
          <Route path="/pedir" element={perfil.permitidas.has('pedir') || perfil.permitidas.has('pedidos') ? <Pedidos /> : <SinPermiso />} />
          <Route path="/gastos" element={perfil.permitidas.has('gastos') ? <Gastos /> : <SinPermiso />} />
          <Route path="/deudas" element={perfil.permitidas.has('deudas') ? <Deudas /> : <SinPermiso />} />
          <Route path="/conteo" element={perfil.permitidas.has('conteo') ? <Conteo /> : <SinPermiso />} />
          <Route path="/recaudo" element={perfil.permitidas.has('recaudo') ? <Recaudo /> : <SinPermiso />} />
          <Route path="/metricas" element={perfil.permitidas.has('metricas') ? <Metricas /> : <SinPermiso />} />
          <Route path="/salarios" element={perfil.rol === 'admin' && perfil.permitidas.has('salarios') ? <Salarios /> : <SinPermiso />} />
          <Route path="/informes" element={perfil.permitidas.has('informes') ? <Informes /> : <SinPermiso />} />
          <Route path="/historial" element={perfil.permitidas.has('historial') ? <Historial /> : <SinPermiso />} />
          <Route path="/usuarios" element={perfil.permitidas.has('usuarios') ? <Usuarios /> : <SinPermiso />} />
          <Route path="/alertas" element={<Alertas />} />
          <Route path="/mas" element={<Mas />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
