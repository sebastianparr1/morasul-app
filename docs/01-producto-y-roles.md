# Producto y roles

## Qué hace la app
Ventas por sede, producción por lotes, envíos Principal → Gacha, pedidos de Gacha, gastos, deudas (fiado), recaudo de efectivo, conteo de los viernes, métricas, informe quincenal y alertas.

## Roles (enum `app_role`: admin, seller, production + nuevo `observer`)
| Rol en la app | Valor en BD | Personas |
|---|---|---|
| Admin | admin | Sebas (John después) |
| Producción | production | Francy. Tiene TODO lo de Ventas además de producción |
| Venta | seller | Gloria, Maria Claudia (sede Gacha). Solo vende |
| Observador | observer | Julián. Solo ve el Panel |

Usuario "Prueba": borrar al migrar. Los usuarios y contraseñas actuales se conservan.

La matriz completa está en `design/Roles.dc.html`. Resumen:
- Barra de abajo. Admin y Producción: Panel, Ventas, Producción, Envíos, Más. Venta: Panel, Ventas, Envíos, Más. Observador: Panel, Más (vacío).
- Más. Admin: Pedidos, Recaudo, Deudas, Gastos, Conteo, Historial, Métricas, Informes, Usuarios. Producción: Pedidos, Deudas, Gastos, Conteo. Venta: Pedir helados, Deudas, Gastos, Conteo.
- "Su sede": Producción actúa en Principal, Venta en Gacha, el admin en las dos. Aplica a vender, corregir ventas y ver historial de ventas/gastos.
- Solo admin: editar o anular gastos, recaudo, métricas, informes, historial de correcciones, ajustar inventario, usuarios.
- `user_tab_permissions` (tabs existentes: lotes, produccion, recepcion, ventas) se conserva; el admin puede ajustar pestañas por persona en Usuarios. Agregar claves nuevas: panel, envios, pedidos, gastos, deudas, recaudo, conteo, historial, metricas, informes, usuarios.
- Sin permiso → pantalla `SinPermiso`.

## Sesión
Se inicia sesión una vez por celular y la sesión se mantiene. En iPhone: primero "Agregar a pantalla de inicio" y luego entrar desde ahí. Login por usuario + contraseña (existe `get_email_by_username`).

## Panel (igual para todos)
Tarjetas Principal hoy y Gacha hoy, sabor del día, más vendido del mes, menos vendido del mes, y un mosaico por sabor con stock Principal y Gacha. Debajo, alertas según rol:
- Admin: stock bajo Principal, stock bajo Gacha, lotes por vencer (8 días), pedidos de Gacha, envíos por confirmar.
- Producción: stock bajo Principal, lotes por vencer, pedidos de Gacha, conteo del viernes.
- Venta: envíos por confirmar, "se están acabando" en Gacha, conteo del viernes.
- Observador: stock bajo en las dos sedes.
La campana está en todas las pantallas (`Alertas.dc.html`). Avisos push al celular: después.

## Reglas de negocio
- Precios (fijos, solo cuatro, editables solo por el admin en `configuracion`): Principal crema $3.000 y agua $2.000; Gacha crema $2.000 y agua $1.500. Claves `precio_{sede}_{crema|agua}`. No hay precios por sabor ni precio alterno. La app los lee de la configuración, no los fija en el código.
- Sabores: Feijoa, Guanábana, Limón (crema y agua), Mango (agua), Maracuyá (crema y agua), Mora (crema y agua), Naranja (agua), Queso con bocadillo (crema; en tarjetas "Queso"). Crema y agua del mismo sabor comparten color y el nombre dice "crema" o "agua".
- **Mora mini**: sabor inactivo (`active = false`). No se ofrece para producir ni vender (la app lo oculta y la base lo rechaza en `registrar_venta` y `crear_tanda`), pero se conserva porque tiene ventas y producción históricas que deben seguir apareciendo en métricas e informes. Una venta vieja que lo incluye se puede corregir; no se puede agregar a una venta nueva.
- Sin stock no se puede vender ni enviar (bloquear).
- Pagos: Efectivo, Nequi, Llave, Dividido (efectivo + Nequi o Llave) y Fiado.
- Ventas: cualquiera con acceso a la sede de la venta la puede corregir (no solo quien la hizo; el admin corrige todas), sin límite de tiempo, con motivo obligatorio. Se hace con `corregir_venta` (que guarda quién/cuándo/por qué/antes/después en `venta_correcciones`). No usa `actualizar_orden` porque esa función solo deja corregir al creador.
- **Fiado**: se anota en "Cobrar" con nombre de la persona. El stock baja, el dinero NO cuenta hasta "Ya pagó" (ahí se elige Efectivo/Nequi/Llave y entra a las ventas de ESE día y a la quincena). Siempre se paga completo. Se muestra el total por persona. Cualquiera con acceso a Ventas puede anotar y marcar pagado.
- **Pedidos**: Gacha elige cantidades por sabor → alerta a Principal → Principal despacha → se vuelve un envío normal que Gacha confirma.
- **Envíos**: Principal crea, Gacha confirma lo recibido (hay `quantity_sent` / `quantity_received`; diferencias quedan en Auditoría). Al enviar, Principal baja de inmediato y Gacha lo ve "En camino" hasta que confirme (vista `stock_disponible`); si llega menos, el sobrante vuelve a Principal; si llega más, el extra se descuenta de Principal.
  - **Si Gacha no confirma, solo el admin puede cerrar el envío pendiente** (levanta el bloqueo; ambas acciones exigen motivo, guardan quién y cuándo y aparecen en la Auditoría): **"Confirmar por Gacha"** (indica lo recibido por sabor, con las mismas reglas de diferencia) o **"Devolver a Principal"** (cancela el envío con estado `devuelta`, sin borrar nada; los helados vuelven al stock disponible de Principal y Gacha no recibe nada). Ambas necesitan conexión. Gacha recibe una alerta del cambio.
- **Lotes**: un lote = un sabor + una tanda. Código `L001 V 20 FEB 2027` (consecutivo, V = vence, fecha). Se imprime en la bolsa. Guarda sabor, cantidad, fecha de fabricación y vencimiento. Las ventas NO tocan lotes (solo descuentan inventario). Lotes viejos conservan su código y se muestran con la etiqueta "Lote anterior". Búsqueda por número de lote. Toda producción crea un lote. Alerta 8 días antes de vencer.
- **Conteo de los viernes**: lo hacen Venta (Gacha), Producción (Principal) y el admin (las dos). El stock esperado es `stock_disponible` (no `stock_calculated`): cuenta lo que hay en el congelador, sin lo que va en camino. Las diferencias se aplican solas como ajustes de inventario ("Conteo del viernes", con la hora real del conteo), quedan anotadas (quién, cuándo) y avisan al admin. Cada sabor lleva opcionalmente "el lote más viejo" (guardado en `conteo_items.lote_mas_viejo_id`). Funciona sin señal (cola con UUID).
- **Conteo inicial** (solo admin; pestaña "Conteo inicial" en Conteo): fija el inventario de UNA sede, sabor por sabor (obligatorios todos los activos), para arrancar la nueva etapa de cero. Ajusta todos los sabores con el motivo "Conteo inicial, nueva etapa", **no genera alertas de diferencia** y marca el inicio de la etapa de esa sede (`configuracion.etapa_inicio_<sede>`), desde donde cuenta el primer recaudo. Pide confirmar que se entiende que reemplaza el inventario. Lo que va en camino no se cuenta (Gacha lo recibe después y se le suma).
- **Gastos**: cualquiera registra. Categorías fijas: Ingredientes, Empaques, Transporte, Servicios, Arreglos, Otros. Sede, "salió de" (Efectivo/Nequi), foto del recibo opcional, quién lo hizo. Todos se pagan de la caja de la sede. Solo admin edita o anula (motivo obligatorio, queda marcado "Editado").
- **Recaudo**: solo el efectivo se recoge en mano (Nequi y Llave van directo a la cuenta). Base de caja = monto fijo por sede (default $80.000) que se queda en la caja. **A recoger = efectivo vendido (ventas en efectivo + deudas fiadas cobradas en efectivo) − gastos pagados en efectivo de esa sede, desde el último recaudo.** La base NO se resta: se queda en la caja, y en la caja debe haber base + lo recogido. El primer recaudo de una sede cuenta desde su conteo inicial (si no hay, desde el inicio del día). Solo admin y con conexión. Se registra lo que realmente se recogió y la diferencia (±$500 tolerancia visual). Historial por sede.
- **Métricas** (`Metricas.dc.html`; reglas de cálculo en `03-base-de-datos.md`, Fase 8: los helados cuentan el día de la venta, el dinero de una deuda el día en que se paga, incluye sabores inactivos, y sin registro de gastos antes de la nueva etapa): período (quincena, mes, fechas) y sede. Siempre muestra "Efectivo para recoger = efectivo − gastos", Nequi y Llave "a la cuenta", gastos descontados con fecha/categoría/concepto, ventas menos gastos, y unidades Y dinero por sabor.
- **Informe quincenal** (`Informe.dc.html`): se genera automático al cerrar la quincena (1–15, 16–fin) y queda guardado en la cuenta del admin, con botón Descargar PDF. Contenido: resumen por sede (helados, vendido, efectivo/Nequi/Llave), resultado (ventas − gastos, a la cuenta, efectivo a recoger), gastos, recaudos y deudas (cobradas y pendientes), sabores más vendidos con dinero, desglose diario, y Auditoría (correcciones de inventario, ventas corregidas, gastos editados, diferencias en recepciones).

## Salarios (solo admin)
Pestaña en Más, fija para el rol admin (no se puede dar a otras cuentas desde Usuarios): salario producción (helados producidos en el mes × `salario_produccion_por_helado`), salario admin (`salario_admin_porcentaje` % de lo recaudado) y lo que queda en Morasul = recaudado − salario producción − salario admin − gastos del mes (puede ser negativo y se muestra en rojo; enlace al detalle de gastos del mes). El cálculo es la función `salarios_mes(mes)`, que solo ejecuta el admin. Sin conexión muestra la última cifra guardada del mes, sin poder cambiar nada.
