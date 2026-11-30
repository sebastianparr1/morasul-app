// Colores y glifos por sabor: docs/02-diseno.md y design/Glyph.dc.html.
// Los nombres reales de la base son irregulares ("Feijoa ", "Limon", "Mora - Agua "), por eso se normalizan.
export type Fruta = 'oval' | 'lemon' | 'cluster' | 'round' | 'mango' | 'wedge'

export interface Estilo { nombre: string; corto?: string; bg: string; fruit: string; leaf: string; dark: string; kind: Fruta }

const ESTILOS: Record<string, Estilo> = {
  feijoa: { nombre: 'Feijoa', bg: '#DDF0C2', fruit: '#8DC63F', leaf: '#4A7A1E', dark: '#4F7F1A', kind: 'oval' },
  guanabana: { nombre: 'Guanábana', bg: '#FBFAF2', fruit: '#CFD3BC', leaf: '#7C8A6C', dark: '#7C8A6C', kind: 'oval' },
  limon: { nombre: 'Limón', bg: '#BFD9A8', fruit: '#2F7D32', leaf: '#1F5A22', dark: '#1F6B2A', kind: 'lemon' },
  mango: { nombre: 'Mango', bg: '#FFD3C2', fruit: '#F26B4E', leaf: '#4F7F2C', dark: '#C2442B', kind: 'mango' },
  maracuya: { nombre: 'Maracuyá', bg: '#FFF1A0', fruit: '#F0BE12', leaf: '#6F8A24', dark: '#8A6A00', kind: 'round' },
  mora: { nombre: 'Mora', bg: '#DCCBF2', fruit: '#6A2FB8', leaf: '#4F7F2C', dark: '#4B1F8A', kind: 'cluster' },
  naranja: { nombre: 'Naranja', bg: '#FFD9B0', fruit: '#F58220', leaf: '#4F7F2C', dark: '#B85A00', kind: 'round' },
  queso: { nombre: 'Queso con bocadillo', corto: 'Queso', bg: '#E8BFC9', fruit: '#F3C649', leaf: '#8B1E3F', dark: '#7B1631', kind: 'wedge' },
}
const NEUTRO: Estilo = { nombre: '', bg: '#E8E4F6', fruit: '#9C97B5', leaf: '#5B5280', dark: '#5B5280', kind: 'round' }

export function claveSabor(nombre: string): string {
  const k = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/-?\s*agua\s*$/, '').replace(/\bmini\b/, '').replace(/[-\s]+$/, '').trim()
  return k.startsWith('queso') ? 'queso' : k
}

export interface SaborBD { id: string; name: string; tipo: string; active: boolean | null; vida_util_meses: number | null }

export interface Sabor extends Estilo {
  id: string
  clave: string
  /** false = ya no se produce ni se vende (p. ej. Mora mini), pero sus ventas históricas siguen apareciendo */
  activo: boolean
  vidaMeses: number | null
  tipo: 'Crema' | 'Agua'
  /** "Limón crema" cuando existen crema y agua del mismo sabor; si no, solo el nombre */
  label: string
  /** para tarjetas resumen ("Queso") */
  etiquetaCorta: string
}

export function armarSabores(filas: SaborBD[]): Sabor[] {
  const tiposPorClave = new Map<string, Set<string>>()
  for (const f of filas.filter((x) => x.active !== false)) {
    const c = claveSabor(f.name)
    if (!tiposPorClave.has(c)) tiposPorClave.set(c, new Set())
    tiposPorClave.get(c)!.add(f.tipo)
  }
  return filas
    .map((f): Sabor => {
      const clave = claveSabor(f.name)
      const e = ESTILOS[clave] ?? { ...NEUTRO, nombre: f.name.trim() }
      const tipo = f.tipo === 'agua' ? 'Agua' : 'Crema'
      const ambos = (tiposPorClave.get(clave)?.size ?? 1) > 1
      const mini = /mini/i.test(f.name)
      const label = mini ? `${e.nombre} mini` : ambos ? `${e.nombre} ${tipo.toLowerCase()}` : e.nombre
      return { ...e, id: f.id, clave, activo: f.active !== false, vidaMeses: f.vida_util_meses, tipo, label, etiquetaCorta: ambos && !mini ? label : (mini ? label : (e.corto ?? e.nombre)) }
    })
    .sort((a, b) => a.clave.localeCompare(b.clave) || (a.tipo === b.tipo ? 0 : a.tipo === 'Crema' ? -1 : 1))
}

/** Nombres tal como los muestra la app, a partir de la lista de sabores de un informe (incluye inactivos: "Mora mini").
 *  Es la misma regla que usa la Edge Function que arma el PDF. */
export function etiquetasSabores(info: { id: string; name: string; tipo: string; active: boolean }[]): Record<string, string> {
  return Object.fromEntries(armarSabores(info.map((f) => ({ id: f.id, name: f.name, tipo: f.tipo, active: f.active, vida_util_meses: null }))).map((s) => [s.id, s.label]))
}
