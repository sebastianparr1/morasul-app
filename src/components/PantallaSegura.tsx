import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props { children: ReactNode; nombre?: string }
interface Estado { error: Error | null }

/** Error boundary: si una pantalla falla al dibujarse, se muestra el error real con "Reintentar" en vez de dejar todo en blanco.
 *  En el Layout va con key={ruta}: cada pantalla tiene el suyo y cambiar de pantalla lo reinicia. */
export default class PantallaSegura extends Component<Props, Estado> {
  state: Estado = { error: null }

  static getDerivedStateFromError(error: Error): Estado { return { error } }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[pantalla${this.props.nombre ? ' ' + this.props.nombre : ''}]`, error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div role="alert" className="mt-4 rounded-card bg-err-bg px-[18px] py-5 text-err-dark">
        <div className="font-display text-xl font-semibold">Esta pantalla tuvo un problema</div>
        <div className="mt-1.5 text-sm font-bold leading-[1.4]">El resto de la app sigue funcionando. Lo que ya registraste no se perdió.</div>
        <div className="mt-2 break-words rounded-[14px] bg-white/70 px-3 py-2 text-[13px] font-bold">{error.message || String(error)}</div>
        <div className="mt-3.5 flex gap-2.5">
          <button onClick={() => this.setState({ error: null })} className="h-12 flex-1 rounded-2xl bg-brand text-[15px] font-extrabold text-white">Reintentar</button>
          <button onClick={() => window.location.reload()} className="h-12 flex-1 rounded-2xl border-2 border-brand bg-white text-[15px] font-extrabold text-brand">Recargar la app</button>
        </div>
      </div>
    )
  }
}
