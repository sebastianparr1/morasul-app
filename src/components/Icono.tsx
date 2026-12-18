import type { Seccion } from '../lib/permisos'

// Trazos tomados de design/Mas.dc.html y PanelAncho.dc.html
export const ICONOS: Record<string, string> = {
  panel: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  ventas: 'M5 8h14l-1 12H6L5 8ZM9 8a3 3 0 0 1 6 0',
  produccion: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 8v8M8 12h8',
  envios: 'M3 7h11v9H3zM14 10h4l3 3v3h-7',
  mas: 'M5 12h.01M12 12h.01M19 12h.01',
  gastos: 'M4 7h16v12H4zM4 11h16M8 15h3',
  recaudo: 'M12 3v12M7 10l5 5 5-5M5 20h14',
  deudas: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2',
  conteo: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',
  historial: 'M4 5h16M4 12h16M4 19h10',
  metricas: 'M5 20V10M12 20V4M19 20v-7',
  salarios: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM14.5 9.2c-.6-.8-1.5-1.2-2.5-1.2-1.4 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2c-1 0-1.9-.4-2.5-1.2M12 6.5V8M12 16v1.5',
  usuarios: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.6-3.4 3.2-5 6.5-5s5.9 1.6 6.5 5M17 8a3 3 0 0 1 0 6M19 15.5c1.6.6 2.3 2 2.5 4.5',
  pedidos: 'M12 5v14M5 12h14',
  pedir: 'M12 5v14M5 12h14',
  informes: 'M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6',
  campana: 'M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15L6 17ZM10 21h4',
  candado: 'M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3',
}

export function Icono({ nombre, size = 24, color = 'currentColor' }: { nombre: Seccion | string; size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONOS[nombre] ?? ''} />
    </svg>
  )
}

// Título, subtítulo y colores de cada opción de "Más" (design/Mas.dc.html)
export const CATALOGO: Partial<Record<Seccion, { titulo: string; sub: string; bg: string; fg: string }>> = {
  gastos: { titulo: 'Gastos', sub: 'Registrar y ver gastos', bg: '#FFE3D6', fg: '#B24A1E' },
  recaudo: { titulo: 'Recaudo', sub: 'Efectivo que recoges', bg: '#DDF0C2', fg: '#2F5A12' },
  deudas: { titulo: 'Deudas', sub: 'Helados fiados', bg: '#FFF1A0', fg: '#7A5A00' },
  conteo: { titulo: 'Conteo', sub: 'Conteo del viernes', bg: '#DCCBF2', fg: '#4B1F8A' },
  historial: { titulo: 'Historial', sub: 'Movimientos y correcciones', bg: '#D6E6F5', fg: '#1F4E7A' },
  metricas: { titulo: 'Métricas', sub: 'Ventas, gastos y sabores', bg: '#E8E4F6', fg: '#4A388E' },
  salarios: { titulo: 'Salarios', sub: 'Producción, admin y lo que queda', bg: '#DDF0C2', fg: '#2F5A12' },
  informes: { titulo: 'Informes', sub: 'Resumen de cada quincena', bg: '#FBE6C8', fg: '#7A4A00' },
  usuarios: { titulo: 'Usuarios', sub: 'Personas y permisos', bg: '#F5D6E3', fg: '#8B1E3F' },
  pedidos: { titulo: 'Pedidos', sub: 'Lo que pide Gacha', bg: '#D6F0E8', fg: '#1F6B55' },
  pedir: { titulo: 'Pedir helados', sub: 'Avisar a Principal', bg: '#D6F0E8', fg: '#1F6B55' },
}

export const NOMBRE_NAV: Record<string, string> = {
  panel: 'Panel', ventas: 'Ventas', produccion: 'Producción', envios: 'Envíos', mas: 'Más',
}
