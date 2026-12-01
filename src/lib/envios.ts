import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { ErrorBD } from './errores'

export interface ItemEnvio { flavor_id: string; quantity_sent: number; quantity_received: number | null }

export interface EnvioConfirmado {
  id: string
  date: string
  status: 'confirmada' | 'editada' | 'devuelta'
  confirmed_at: string | null
  edit_reason: string | null
  reception_items: ItemEnvio[]
}

/** Últimos envíos ya confirmados (docs/01: "editada" = llegó con diferencia, motivo en edit_reason) */
export function useEnviosHist() {
  return useQuery({
    queryKey: ['envios-hist'],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('receptions')
        .select('id, date, status, confirmed_at, edit_reason, reception_items(flavor_id, quantity_sent, quantity_received)')
        .in('status', ['confirmada', 'editada', 'devuelta']).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(40)
      if (error) throw new ErrorBD(error)
      return (data ?? []) as unknown as EnvioConfirmado[]
    },
  })
}

export interface PedidoFila {
  id: string
  estado: 'pedido' | 'despachado' | 'cancelado'
  /** "Envío devuelto, falta despachar" cuando el admin devolvió el envío y el pedido volvió a por despachar */
  nota: string | null
  pedido_por: string | null
  creado_en: string
  despachado_en: string | null
  reception_id: string | null
  pedido_items: { flavor_id: string; cantidad: number }[]
  receptions: { status: string; reception_items: ItemEnvio[] } | null
}

export function usePedidos() {
  return useQuery({
    queryKey: ['pedidos'],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('pedidos')
        .select('id, estado, nota, pedido_por, creado_en, despachado_en, reception_id, pedido_items(flavor_id, cantidad), receptions!pedidos_reception_id_fkey(status, reception_items(flavor_id, quantity_sent, quantity_received))')
        .order('creado_en', { ascending: false }).limit(60)
      if (error) throw new ErrorBD(error)
      return (data ?? []) as unknown as PedidoFila[]
    },
  })
}

export function usePerfiles() {
  return useQuery({
    queryKey: ['perfiles'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('user_id, full_name, username')
      if (error) throw new ErrorBD(error)
      return Object.fromEntries((data ?? []).map((p) => [p.user_id, p.full_name || p.username])) as Record<string, string>
    },
  })
}

/** Cuánto salió de cada sabor del pedido (para avisar cuando salió incompleto) */
export function faltantes(pedido: PedidoFila['pedido_items'], enviado: { flavor_id: string; quantity_sent: number }[]) {
  const sale = new Map<string, number>()
  for (const i of enviado) sale.set(i.flavor_id, (sale.get(i.flavor_id) ?? 0) + i.quantity_sent)
  return pedido.map((p) => ({ flavor_id: p.flavor_id, pidio: p.cantidad, sale: sale.get(p.flavor_id) ?? 0 })).filter((x) => x.sale < x.pidio)
}

export interface AccionAdmin { reception_id: string; tipo: 'confirmado_por_admin' | 'devuelto'; cuando: string; por: string; motivo: string }

/** Acciones del admin sobre envíos (confirmó por Gacha / devolvió a Principal). Solo el admin las puede leer (RLS). */
export function useAccionesEnvio(activo: boolean) {
  return useQuery({
    queryKey: ['envio-acciones'],
    enabled: activo,
    queryFn: async () => {
      const { data, error } = await supabase.from('envio_acciones').select('reception_id, tipo, cuando, por, motivo').order('cuando', { ascending: false }).limit(100)
      if (error) throw new Error(error.message)
      return Object.fromEntries(((data ?? []) as AccionAdmin[]).map((a) => [a.reception_id, a])) as Record<string, AccionAdmin>
    },
  })
}
