// Errores de consultas: se conserva lo que dice la base (código, detalle, pista) y se distingue "sin señal" de "falló la consulta".
export interface ErrorPostgrest { message: string; code?: string; details?: string | null; hint?: string | null }

export class ErrorBD extends Error {
  code?: string
  details?: string
  hint?: string
  constructor(e: ErrorPostgrest) {
    super(e.message)
    this.name = 'ErrorBD'
    this.code = e.code
    this.details = e.details ?? undefined
    this.hint = e.hint ?? undefined
  }
}

/** true solo si de verdad no hay red: el navegador dice que no hay conexión o la petición falló por la red.
 *  Un error de la base (RLS, consulta mal armada, función) NO es "sin conexión". */
export function esErrorDeRed(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (e instanceof ErrorBD && e.code) return false
  const m = String((e as { message?: string })?.message ?? e ?? '').toLowerCase()
  return /failed to fetch|networkerror|network request failed|network error|load failed|err_internet|err_network|timeout|timed out|abort/.test(m)
}

/** Texto técnico corto para mostrar bajo el mensaje (código y detalle reales) */
export function detalleError(e: unknown): string {
  const x = e as Partial<ErrorBD> & { message?: string }
  const partes = [x?.message ?? String(e ?? 'Error desconocido')]
  if (x?.code) partes.push(`(código ${x.code})`)
  if (x?.hint) partes.push(`Pista: ${x.hint}`)
  return partes.join(' ')
}
