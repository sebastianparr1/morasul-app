// Morasul Cream: Edge Function "generar-informe" (Fase 8).
// Crea el informe de una quincena cerrada: lo calcula con la función SQL _reporte_periodo (la misma de Métricas), arma el PDF,
// lo guarda en Storage (bucket privado "informes") y en la tabla "informes". Dos formas de llamarla:
//  * pg_cron (día 16 y día 1 a las 00:05 de Bogotá) con el header x-cron-token, que se verifica con cron_token_valido()
//  * el admin desde la app (botón "Generar" / "Volver a generar") con su sesión; solo admin.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { PDFDocument, StandardFonts, rgb } from 'https://esm.sh/pdf-lib@1.17.1'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-token',
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

// ---------- Fechas (siempre America/Bogota) ----------
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const DIAS3 = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const pad = (n: number) => String(n).padStart(2, '0')
function hoyBogota(): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  return p
}
function quincenaCerrada(hoy: string): { desde: string; hasta: string } {
  const [y, m, d] = hoy.split('-').map(Number)
  if (d >= 16) return { desde: `${y}-${pad(m)}-01`, hasta: `${y}-${pad(m)}-15` }
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1
  return { desde: `${py}-${pad(pm)}-16`, hasta: `${py}-${pad(pm)}-${pad(new Date(Date.UTC(py, pm, 0)).getUTCDate())}` }
}
function esQuincena(desde: string, hasta: string): boolean {
  const [y, m, d1] = desde.split('-').map(Number); const [y2, m2, d2] = hasta.split('-').map(Number)
  if (y !== y2 || m !== m2) return false
  return (d1 === 1 && d2 === 15) || (d1 === 16 && d2 === new Date(Date.UTC(y, m, 0)).getUTCDate())
}
const fechaLarga = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${d} de ${MESES[m - 1]} de ${y}` }
const fechaCorta = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${d} ${MES3[m - 1]}` }
const diaCorto = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${DIAS3[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}` }
const bogota = (ts: string) => new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' }).format(new Date(ts))
const fechaDeTs = (ts: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts))
const money = (n: number) => (n < 0 ? '-$' : '$') + String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

// ---------- Nombres de sabor (igual que la app: src/lib/sabores.ts) ----------
const NOMBRES: Record<string, string> = { feijoa: 'Feijoa', guanabana: 'Guanábana', limon: 'Limón', mango: 'Mango', maracuya: 'Maracuyá', mora: 'Mora', naranja: 'Naranja', queso: 'Queso con bocadillo' }
const clave = (n: string) => {
  const k = n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/-?\s*agua\s*$/, '').replace(/\bmini\b/, '').replace(/[-\s]+$/, '').trim()
  return k.startsWith('queso') ? 'queso' : k
}
function etiquetas(info: { id: string; name: string; tipo: string; active: boolean }[]): Record<string, string> {
  const tipos = new Map<string, Set<string>>()
  for (const f of info.filter((x) => x.active)) { const c = clave(f.name); if (!tipos.has(c)) tipos.set(c, new Set()); tipos.get(c)!.add(f.tipo) }
  const out: Record<string, string> = {}
  for (const f of info) {
    const c = clave(f.name); const base = NOMBRES[c] ?? f.name.trim(); const mini = /\bmini\b/i.test(f.name)
    out[f.id] = mini ? `${base} mini` : (tipos.get(c)?.size ?? 1) > 1 ? `${base} ${f.tipo === 'agua' ? 'agua' : 'crema'}` : base
  }
  return out
}

// ---------- PDF ----------
// Helvetica (WinAnsi) no tiene todos los símbolos: se limpian los que no existen
const limpia = (t: string) => String(t ?? '').replace(/[−–—]/g, '-').replace(/[→]/g, '->').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')

async function construirPdf(d: any, meta: { automatico: boolean; generado: string }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const W = 595.28, H = 841.89, M = 40, ANCHO = W - 2 * M
  const morado = rgb(0.29, 0.22, 0.56), tinta = rgb(0.17, 0.13, 0.32), gris = rgb(0.36, 0.32, 0.5), rojo = rgb(0.7, 0.23, 0.12), verde = rgb(0.18, 0.49, 0.12), linea = rgb(0.9, 0.88, 0.95)
  let page = pdf.addPage([W, H]); let y = H - M
  const asegurar = (alto: number) => { if (y - alto < M + 24) { page = pdf.addPage([W, H]); y = H - M } }
  const escribir = (t: string, x: number, size: number, b = false, color = tinta, alinear: 'l' | 'r' = 'l', ancho = 0) => {
    const f = b ? bold : font; const s = limpia(t); const w = f.widthOfTextAtSize(s, size)
    page.drawText(s, { x: alinear === 'r' ? x + ancho - w : x, y, size, font: f, color })
  }
  const partir = (t: string, size: number, ancho: number, b = false): string[] => {
    const f = b ? bold : font; const palabras = limpia(t).split(/\s+/); const lineas: string[] = []; let act = ''
    for (const p of palabras) { const prueba = act ? act + ' ' + p : p; if (f.widthOfTextAtSize(prueba, size) > ancho && act) { lineas.push(act); act = p } else act = prueba }
    if (act) lineas.push(act); return lineas.length ? lineas : ['']
  }
  const parrafo = (t: string, size = 10, color = tinta, b = false, x = M, ancho = ANCHO) => {
    for (const l of partir(t, size, ancho, b)) { asegurar(size + 5); y -= size + 3; escribir(l, x, size, b, color); }
  }
  const titulo = (t: string) => { asegurar(34); y -= 22; escribir(t, M, 14, true, morado); y -= 6; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: linea }) }
  const sub = (t: string) => { asegurar(24); y -= 8; parrafo(t, 10.5, tinta, true) }
  const fila = (cols: string[], anchos: number[], opciones: { b?: boolean; color?: any; size?: number } = {}) => {
    const size = opciones.size ?? 9.5
    const trozos = cols.map((c, i) => partir(c, size, anchos[i] - 4, opciones.b))
    const n = Math.max(...trozos.map((t) => t.length))
    asegurar(n * (size + 3) + 4)
    for (let k = 0; k < n; k++) {
      y -= size + 3; let x = M
      cols.forEach((_, i) => { const t = trozos[i][k]; if (t !== undefined) escribir(t, x, size, opciones.b ?? false, opciones.color ?? tinta, i === 0 ? 'l' : 'r', anchos[i]); x += anchos[i] })
    }
    page.drawLine({ start: { x: M, y: y - 3 }, end: { x: W - M, y: y - 3 }, thickness: 0.3, color: linea }); y -= 3
  }

  const lab = etiquetas(d.sabores_info)
  const usuario = (id: string | null) => (id && d.usuarios?.[id]) || '-'
  const nom = (s: string) => (s === 'gacha' ? 'Gacha' : 'Principal')
  const { desde, hasta } = d.periodo

  // Totales
  const dias: any[] = d.dias
  const sum = (arr: any[], k: string) => arr.reduce((a, x) => a + Number(x[k] ?? 0), 0)
  const porSede = (s: string) => dias.filter((x) => x.sede === s)
  const dinero = (arr: any[]) => sum(arr, 'efectivo') + sum(arr, 'nequi') + sum(arr, 'llave') + sum(arr, 'sin_desglose')
  const gastos: any[] = d.gastos
  const sinReg = d.gastos_registro.sin_registro, parcial = d.gastos_registro.parcial
  const gastosTotal = sum(gastos, 'monto')
  const efectivoVend = sum(dias, 'efectivo')
  const gastosEfectivo = Number(d.efectivo.principal.gastos_efectivo) + Number(d.efectivo.gacha.gastos_efectivo)
  const aRecoger = Number(d.efectivo.principal.esperado) + Number(d.efectivo.gacha.esperado)

  // Encabezado
  page.drawRectangle({ x: M, y: y - 74, width: ANCHO, height: 74, color: morado })
  y -= 26; escribir('Morasul Cream', M + 14, 11, false, rgb(0.85, 0.83, 0.94))
  y -= 22; escribir('Informe quincenal', M + 14, 20, true, rgb(1, 1, 1))
  y -= 18; escribir(`${desde.slice(8) === '01' ? '1' : Number(desde.slice(8))} al ${fechaLarga(hasta)}`, M + 14, 11, false, rgb(1, 1, 1))
  y -= 14; escribir(`Generado el ${meta.generado} - ${meta.automatico ? 'automatico' : 'manual'}`, M + 14, 8.5, false, rgb(0.85, 0.83, 0.94))
  y -= 12

  // Resumen por sede
  titulo('Resumen por sede')
  const A = [ANCHO * 0.34, ANCHO * 0.22, ANCHO * 0.22, ANCHO * 0.22]
  fila(['', 'Principal', 'Gacha', 'Total'], A, { b: true, color: gris })
  const P = porSede('principal'), G = porSede('gacha')
  fila(['Helados', String(sum(P, 'unidades')), String(sum(G, 'unidades')), String(sum(dias, 'unidades'))], A)
  fila(['Vendido (dinero recibido)', money(dinero(P)), money(dinero(G)), money(dinero(dias))], A, { b: true })
  fila(['Efectivo', money(sum(P, 'efectivo')), money(sum(G, 'efectivo')), money(efectivoVend)], A)
  fila(['Nequi', money(sum(P, 'nequi')), money(sum(G, 'nequi')), money(sum(dias, 'nequi'))], A)
  fila(['Llave', money(sum(P, 'llave')), money(sum(G, 'llave')), money(sum(dias, 'llave'))], A)
  if (sum(dias, 'sin_desglose') > 0) fila(['Sin desglose de pago*', money(sum(P, 'sin_desglose')), money(sum(G, 'sin_desglose')), money(sum(dias, 'sin_desglose'))], A, { color: gris })
  parrafo('Los helados cuentan el dia en que se vendieron. El dinero de una deuda fiada cuenta el dia en que se paga.', 8.5, gris)
  if (sum(dias, 'sin_desglose') > 0) parrafo(`* Ventas anteriores al ${d.primera_orden ? fechaLarga(d.primera_orden) : 'modelo de ordenes'}: se conoce el total, no el medio de pago.`, 8.5, gris)

  // Resultado
  titulo('Resultado')
  const B = [ANCHO * 0.7, ANCHO * 0.3]
  fila(['Ventas (dinero recibido)', money(dinero(dias))], B)
  if (sinReg) {
    fila(['Gastos', 'Sin registro'], B, { color: gris })
    fila(['Nequi y Llave (a la cuenta)', money(sum(dias, 'nequi') + sum(dias, 'llave'))], B)
    parrafo(`Esta quincena es anterior a la nueva etapa: los gastos no se registraban en la aplicacion, por eso no se muestran ni se restan ${''}(ni $0). No se calcula "ventas menos gastos" ni "efectivo a recoger".`, 9, gris)
  } else {
    fila(['Gastos', '- ' + money(gastosTotal)], B, { color: rojo })
    fila(['Ventas menos gastos', money(dinero(dias) - gastosTotal)], B, { b: true })
    fila(['Nequi y Llave (a la cuenta)', money(sum(dias, 'nequi') + sum(dias, 'llave'))], B)
    fila(['Efectivo a recoger', money(aRecoger)], B, { b: true, color: verde })
    parrafo(`Efectivo ${money(efectivoVend)} (ventas y deudas cobradas) - gastos en efectivo ${money(gastosEfectivo)}. La base de caja no se cuenta.`, 8.5, gris)
    if (parcial) parrafo(`Solo incluye gastos desde el ${fechaLarga(d.gastos_registro.desde)}: antes de esa fecha no hay registro de gastos.`, 8.5, rojo)
  }

  // Descuentos y precios especiales (migracion 022). Un informe calculado sin esta parte simplemente no la muestra.
  const aj: any = d.ajustes_precio
  if (aj) {
    titulo('Descuentos y precios especiales')
    const s2 = (k: string) => (aj.sedes ?? []).reduce((a: number, x: any) => a + Number(x[k] ?? 0), 0)
    fila(['Ventas brutas (a precio de lista)', money(s2('bruto'))], B)
    fila(['Rebaja por precios especiales', (s2('excepciones') > 0 ? '- ' : s2('excepciones') < 0 ? '+ ' : '') + money(Math.abs(s2('excepciones')))], B)
    fila(['Descuentos', (s2('descuentos') > 0 ? '- ' : '') + money(s2('descuentos'))], B)
    fila(['Ventas netas (lo realmente cobrado)', money(s2('neto'))], B, { b: true })
    fila(['Ventas con descuento', String(s2('con_descuento')) + ' de ' + String(s2('ventas'))], B)
    fila(['Ventas con precio especial', String(s2('con_excepcion')) + ' de ' + String(s2('ventas'))], B)
    parrafo('Ventas netas cuenta lo vendido en la quincena (incluye fiados); el dinero recibido de arriba cuenta lo que ya entro.', 8.5, gris)
  }

  // Gastos
  titulo('Gastos')
  if (sinReg) parrafo('Sin registro de gastos: esta quincena es anterior a la nueva etapa (los gastos se registran desde que arranco la aplicacion).', 9.5, gris)
  else if (gastos.length === 0) parrafo('No hubo gastos registrados en esta quincena.', 9.5, gris)
  else {
    const C = [ANCHO * 0.5, ANCHO * 0.14, ANCHO * 0.18, ANCHO * 0.18]
    for (const g of gastos) fila([`${g.concepto}${g.editado ? ' (editado)' : ''}`, fechaCorta(g.fecha), `${g.categoria} - ${nom(g.sede)}`, money(g.monto)], C)
    if (parcial) parrafo(`Los gastos se registran desde el ${fechaLarga(d.gastos_registro.desde)}.`, 8.5, gris)
  }

  // Recaudos y deudas
  titulo('Recaudos y deudas')
  const D = [ANCHO * 0.5, ANCHO * 0.25, ANCHO * 0.25]
  if (d.recaudos.length === 0) parrafo(sinReg ? 'Sin registro de recaudos: anterior a la nueva etapa.' : 'No hubo recaudos registrados en esta quincena.', 9.5, gris)
  for (const r of d.recaudos) {
    const dif = Number(r.diferencia)
    fila([`${nom(r.sede)} - ${fechaCorta(fechaDeTs(r.hasta))}`, money(r.recogido), dif === 0 ? 'Coincide' : Math.abs(dif) <= 500 ? `Coincide (${dif > 0 ? '+' : '-'}${money(Math.abs(dif))})` : `${dif > 0 ? 'Sobran' : 'Faltan'} ${money(Math.abs(dif))}`], D, { color: Math.abs(dif) <= 500 ? tinta : rojo })
  }
  const cobradas = (d.deudas.cobradas as any[]).reduce((a, x) => a + Number(x.monto), 0)
  const pend: any[] = d.deudas.pendientes_al_cierre
  fila(['Deudas cobradas en la quincena', money(cobradas), ''], D)
  fila(['Fiado nuevo en la quincena', money(Number(d.deudas.nuevas)), ''], D)
  fila(['Deudas pendientes al cierre', money(sum(pend, 'monto')), `${pend.length} ${pend.length === 1 ? 'deuda' : 'deudas'}`], D, { b: true })
  for (const p of pend.slice(0, 12)) fila([`   ${p.nombre} - ${nom(p.sede)}`, money(p.monto), `desde ${fechaCorta(fechaDeTs(p.desde))}`], D, { color: gris, size: 8.5 })

  // Sabores
  titulo('Sabores mas vendidos')
  const porSabor = new Map<string, { u: number; m: number }>()
  for (const s of d.sabores) { const x = porSabor.get(s.flavor_id) ?? { u: 0, m: 0 }; x.u += Number(s.unidades); x.m += Number(s.dinero); porSabor.set(s.flavor_id, x) }
  const top = [...porSabor.entries()].sort((a, b) => b[1].u - a[1].u)
  const E = [ANCHO * 0.1, ANCHO * 0.5, ANCHO * 0.15, ANCHO * 0.25]
  if (top.length === 0) parrafo('No hubo ventas en esta quincena.', 9.5, gris)
  top.forEach(([id, v], i) => fila([String(i + 1), lab[id] ?? 'Sabor', `${v.u} u.`, money(v.m)], E))

  // Desglose diario
  titulo('Desglose diario')
  const F = [ANCHO * 0.25, ANCHO * 0.2, ANCHO * 0.2, ANCHO * 0.35]
  fila(['Dia', 'Principal', 'Gacha', 'Total $'], F, { b: true, color: gris })
  const fechas = [...new Set(dias.map((x) => x.fecha as string))].sort()
  for (const f of fechas) {
    const del = dias.filter((x) => x.fecha === f)
    fila([diaCorto(f), String(sum(del.filter((x) => x.sede === 'principal'), 'unidades')), String(sum(del.filter((x) => x.sede === 'gacha'), 'unidades')), money(dinero(del))], F)
  }
  const totalDias = (new Date(hasta + 'T00:00:00Z').getTime() - new Date(desde + 'T00:00:00Z').getTime()) / 86400000 + 1
  parrafo(`Hubo movimiento en ${fechas.length} de los ${totalDias} dias. Unidades por sede y dinero recibido.`, 8.5, gris)

  // Auditoría
  titulo('Auditoria')
  const au = d.auditoria
  const resumenLineas = (j: any) => ((j?.lineas ?? []) as any[]).map((l) => `${l.quantity} ${lab[l.flavor_id] ?? 'Sabor'}`).join(', ') || '-'
  sub('Ventas corregidas o eliminadas')
  if (au.correcciones_venta.length === 0) parrafo('Ninguna.', 9, gris)
  for (const c of au.correcciones_venta) {
    const eliminada = c.despues?.anulada === true || (Number(c.despues?.total) === 0 && ((c.despues?.lineas ?? []).length === 0))
    const deuda = (c.antes?.deuda_cancelada ?? []).map((d: any) => d.nombre).join(', ')
    parrafo(eliminada
      ? `${bogota(c.cuando)} - ${nom(c.sede)} - ${usuario(c.por)}: VENTA ELIMINADA (era ${money(c.antes.total)}: ${resumenLineas(c.antes)})${deuda ? `; se cancelo la deuda de ${deuda}` : ''}. Motivo: ${c.motivo}`
      : `${bogota(c.cuando)} - ${nom(c.sede)} - ${usuario(c.por)}: ${money(c.antes.total)} (${resumenLineas(c.antes)}) -> ${money(c.despues.total)} (${resumenLineas(c.despues)}). Motivo: ${c.motivo}`, 9)
  }
  sub('Gastos editados o anulados')
  if (au.cambios_gasto.length === 0) parrafo(sinReg ? 'Sin registro (anterior a la nueva etapa).' : 'Ninguno.', 9, gris)
  for (const c of au.cambios_gasto) parrafo(`${bogota(c.cuando)} - ${c.tipo === 'anulacion' ? 'Anulado' : 'Editado'} "${c.concepto}" (${nom(c.sede)}) por ${usuario(c.por)}: ${c.tipo === 'anulacion' ? money(c.antes.monto) : `${money(c.antes.monto)} -> ${money(c.despues.monto)}`}. Motivo: ${c.motivo}`, 9)
  sub('Ajustes de inventario')
  if (au.ajustes_inventario.length === 0) parrafo('Ninguno.', 9, gris)
  for (const a of au.ajustes_inventario) parrafo(`${bogota(a.cuando)} - ${lab[a.flavor_id] ?? 'Sabor'} - ${nom(a.sede)}: ${a.antes} -> ${a.despues}. ${a.motivo} (${usuario(a.por)})`, 9)
  sub('Conteos')
  if (au.conteos.length === 0) parrafo('Ninguno.', 9, gris)
  for (const c of au.conteos) parrafo(`${fechaCorta(c.fecha)} - ${nom(c.sede)} - ${c.tipo === 'inicial' ? 'CONTEO INICIAL (nueva etapa)' : 'Conteo del viernes'} por ${usuario(c.por)}: ${c.sabores} sabores, ${c.contado} helados contados, ${c.tipo === 'inicial' ? 'sin alertas de diferencia' : `${c.diferencias} ${c.diferencias === 1 ? 'diferencia' : 'diferencias'}`}.`, 9)
  sub('Envios con diferencia')
  if (au.envios_diferencia.length === 0) parrafo('Ninguno.', 9, gris)
  for (const e of au.envios_diferencia) parrafo(`Envio del ${fechaCorta(e.fecha_envio)}: ${lab[e.flavor_id] ?? 'Sabor'} - enviados ${e.enviado}, llegaron ${e.recibido ?? '?'} (${Number(e.diferencia) > 0 ? '+' : ''}${e.diferencia}). Motivo: ${e.motivo ?? 'sin motivo'}${e.por ? ` (${usuario(e.por)})` : ''}`, 9)
  sub('Acciones del admin sobre envios')
  if (au.acciones_envio.length === 0) parrafo('Ninguna.', 9, gris)
  for (const a of au.acciones_envio) parrafo(`${bogota(a.cuando)} - ${a.tipo === 'devuelto' ? 'Devolvio a Principal' : 'Confirmo por Gacha'} el envio del ${fechaCorta(a.fecha_envio)} (${usuario(a.por)}). Motivo: ${a.motivo}`, 9)

  // Pie de página con el número
  const paginas = pdf.getPages()
  paginas.forEach((p, i) => p.drawText(limpia(`Morasul Cream - Informe quincenal ${desde} a ${hasta} - pagina ${i + 1} de ${paginas.length}`), { x: M, y: 22, size: 7.5, font, color: gris }))
  return await pdf.save()
}

// ---------- Servidor ----------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const url = Deno.env.get('SUPABASE_URL')!, svc = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!
    const admin = createClient(url, svc, { auth: { persistSession: false } })

    let automatico = false
    let generadoPor: string | null = null
    const token = req.headers.get('x-cron-token')
    if (token) {
      const { data } = await admin.rpc('cron_token_valido', { p_token: token })
      if (data !== true) return json({ error: 'No autorizado' }, 401)
      automatico = true
    } else {
      const u = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } })
      const { data: { user } } = await u.auth.getUser()
      if (!user) return json({ error: 'No autorizado' }, 401)
      const { data: esAdmin } = await admin.rpc('has_role', { _user_id: user.id, _role: 'admin' })
      if (esAdmin !== true) return json({ error: 'Solo el admin puede generar informes' }, 403)
      generadoPor = user.id
    }

    const body = await req.json().catch(() => ({}))
    let { desde, hasta } = body as { desde?: string; hasta?: string }
    const hoy = hoyBogota()
    if (!desde || !hasta) {
      if (!automatico) return json({ error: 'Falta el período' }, 400)
      ;({ desde, hasta } = quincenaCerrada(hoy))
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde!) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta!) || !esQuincena(desde!, hasta!)) return json({ error: 'El informe es de una quincena completa (1–15 o 16–fin de mes)' }, 400)
    if (hasta! >= hoy) return json({ error: 'Esa quincena todavía no ha cerrado' }, 400)

    const { data: base, error } = await admin.rpc('_reporte_periodo', { p_desde: desde, p_hasta: hasta })
    if (error || !base) return json({ error: error?.message ?? 'No se pudo calcular el informe' }, 500)
    // Descuentos y precios especiales (migracion 022): si la funcion aun no existe, el informe sale igual que antes
    const { data: ajustes } = await admin.rpc('_reporte_ajustes', { p_desde: desde, p_hasta: hasta })
    const datos = ajustes ? { ...base, ajustes_precio: ajustes } : base

    const generado = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' }).format(new Date())
    const meta = { automatico, generado_por: generadoPor, generado }
    const pdf = await construirPdf(datos, { automatico, generado })
    const ruta = `${desde}_${hasta}.pdf`
    const subida = await admin.storage.from('informes').upload(ruta, pdf, { contentType: 'application/pdf', upsert: true })
    if (subida.error) return json({ error: 'No se pudo guardar el PDF: ' + subida.error.message }, 500)

    const fila = { periodo_inicio: desde, periodo_fin: hasta, datos: { ...datos, meta }, pdf_path: ruta, generado_en: new Date().toISOString() }
    const { error: e2 } = await admin.from('informes').upsert(fila, { onConflict: 'periodo_inicio,periodo_fin' })
    if (e2) return json({ error: 'No se pudo guardar el informe: ' + e2.message }, 500)
    return json({ ok: true, desde, hasta, pdf_path: ruta, automatico })
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500)
  }
})
