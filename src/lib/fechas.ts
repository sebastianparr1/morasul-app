// Todas las fechas de negocio van en America/Bogota (CLAUDE.md)
const TZ = 'America/Bogota'
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** YYYY-MM-DD de hoy en Bogotá */
export function hoyBogota(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

/** YYYY-MM-DD en Bogotá de un instante (ms) */
export function fechaBogota(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
}

/** "4:42 pm" en hora de Bogotá */
export function horaBogota(ms: number): string {
  return new Intl.DateTimeFormat('es-CO', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ms))
    .replace(/\s*([ap])\.?\s*m\.?/i, ' $1m').toLowerCase()
}

/** Título de día: "Hoy · domingo 29 nov", "Ayer · sábado 28 nov", "Viernes 27 nov" */
export function tituloDia(iso: string, hoy: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dia = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'long' }).format(new Date(Date.UTC(y, m - 1, d)))
  const fecha = `${d} ${MESES[m - 1]}`
  if (iso === hoy) return `Hoy · ${dia} ${fecha}`
  if (iso === sumarDias(hoy, -1)) return `Ayer · ${dia} ${fecha}`
  return `${dia.charAt(0).toUpperCase()}${dia.slice(1)} ${fecha}`
}

export const inicioMes = (iso: string) => iso.slice(0, 8) + '01'

export function sumarDias(iso: string, dias: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const f = new Date(Date.UTC(y, m - 1, d + dias))
  return f.toISOString().slice(0, 10)
}

/** '2026-12-04' → '4 dic' */
export function fechaCorta(iso: string): string {
  const [, m, d] = iso.split('-').map(Number)
  return `${d} ${MESES[m - 1]}`
}

/** Próximo viernes (si hoy es viernes, hoy). '2026-12-04' → 'viernes 4 de diciembre' */
export function proximoViernes(hoy: string): string {
  const [y, m, d] = hoy.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 dom … 5 vie
  const v = sumarDias(hoy, (5 - dow + 7) % 7)
  const [, vm, vd] = v.split('-').map(Number)
  return `viernes ${vd} de ${MESES_LARGO[vm - 1]}`
}

export function hace(ts: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000))
  if (min < 2) return 'Hace un momento'
  if (min < 60) return `Hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return h === 1 ? 'Hace 1 hora' : `Hace ${h} horas`
  const dias = Math.round(h / 24)
  if (dias === 1) return 'Ayer'
  return `Hace ${dias} días`
}

/** '2026-11-19' → 'Mié 19 nov' */
export function diaCorto(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dia = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'short' }).format(new Date(Date.UTC(y, m - 1, d))).replace('.', '')
  return `${dia.charAt(0).toUpperCase()}${dia.slice(1)} ${d} ${MESES[m - 1]}`
}

/** '2026-11-15' → 'noviembre' */
export function nombreMes(iso: string): string {
  const m = Number(iso.split('-')[1])
  return MESES_LARGO[m - 1]
}

/** Último día del mes de una fecha: '2026-11-15' → '2026-11-30' */
export function finDeMes(iso: string): string {
  const [y, m] = iso.split('-').map(Number)
  return `${y}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}

/** Días entre dos fechas ISO (ambas incluidas) */
export function diasEntre(desde: string, hasta: string): number {
  const u = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) }
  return Math.round((u(hasta) - u(desde)) / 86400000) + 1
}
