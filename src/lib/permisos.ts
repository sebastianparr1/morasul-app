// Matriz de design/Roles.dc.html. La seguridad real está en RLS; esto solo decide qué se muestra.
export type Rol = 'admin' | 'production' | 'seller' | 'observer'
export type Sede = 'principal' | 'gacha'

export type Seccion =
  | 'panel' | 'ventas' | 'produccion' | 'envios'
  | 'pedidos' | 'pedir' | 'deudas' | 'gastos' | 'recaudo' | 'conteo'
  | 'historial' | 'metricas' | 'salarios' | 'informes' | 'usuarios'

export const NAV_BASE: Record<Rol, Seccion[]> = {
  admin: ['panel', 'ventas', 'produccion', 'envios'],
  production: ['panel', 'ventas', 'produccion', 'envios'],
  seller: ['panel', 'ventas', 'envios'],
  observer: ['panel'],
}

export const MAS: Record<Rol, Seccion[]> = {
  admin: ['pedidos', 'recaudo', 'deudas', 'gastos', 'conteo', 'historial', 'metricas', 'salarios', 'informes', 'usuarios'],
  production: ['pedidos', 'deudas', 'gastos', 'conteo'],
  seller: ['pedir', 'deudas', 'gastos', 'conteo'],
  observer: [],
}

export const ROL_TEXTO: Record<Rol, string> = {
  admin: 'Administrador',
  production: 'Producción y ventas · Principal',
  seller: 'Ventas · Gacha',
  observer: 'Solo ver',
}

export const sedesDe = (r: Rol): Sede[] =>
  r === 'production' ? ['principal'] : r === 'seller' ? ['gacha'] : ['principal', 'gacha']

// Claves de user_tab_permissions que el admin puede ajustar por persona
export const CLAVE_TAB: Partial<Record<Seccion, string>> = {
  panel: 'panel', ventas: 'ventas', produccion: 'produccion', envios: 'envios',
  pedidos: 'pedidos', pedir: 'pedidos', deudas: 'deudas', gastos: 'gastos', recaudo: 'recaudo',
  conteo: 'conteo', historial: 'historial', metricas: 'metricas', informes: 'informes', usuarios: 'usuarios',
}

export function seccionesPermitidas(rol: Rol, overrides: Record<string, boolean>): Set<Seccion> {
  const base = new Set<Seccion>([...NAV_BASE[rol], ...MAS[rol]])
  for (const s of [...base]) {
    const k = CLAVE_TAB[s]
    if (k && overrides[k] === false && s !== 'panel') base.delete(s)
  }
  return base
}
