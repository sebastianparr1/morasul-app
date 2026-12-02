# Mala señal (sin conexión)

Las sedes tienen señal pobre. Diseño de cada estado en `design/Estados.dc.html`.

- PWA con service worker: la app abre sin señal (cache de la interfaz y de los datos del Panel, sabores, precios, stock).
- Ventas, gastos, deudas pagadas, pedidos y conteos se guardan primero en una cola local (IndexedDB) con un id único generado en el celular (UUID) para que reenviar nunca duplique.
- **Fase 5:** la cola también lleva las confirmaciones de envío recibido (`confirmar_envio`, la hace Gacha, que es la sede con peor señal) y los pedidos (`crear_pedido`). Cada una tiene su UUID; reenviar no duplica y confirmar un envío que otro celular ya confirmó no falla. Lo recibido y confirmado sin señal se suma al stock de Gacha en ese celular al instante. **Crear envíos y despachar pedidos exigen conexión** (el servidor revisa el stock de Principal), igual que registrar producción.
- **Fase 6:** la cola también lleva los **gastos** (UUID = id del gasto; la foto del recibo se guarda en el celular y se sube cuando hay señal, ya reducida a máx. 1280 px), los **fiados** (una venta con el nombre de quien se los lleva) y los **"Ya pagó"** de las deudas. Los pagos de deuda son idempotentes por estado (marcar dos veces no cuenta dos). Editar o anular un gasto (solo admin) exige conexión.
- Al volver la señal, la cola se envía sola, en orden. Estados visibles: "Por enviar", "Enviada", "No se pudo enviar" (con Reintentar).
- Aviso arriba: "Sin señal. Las ventas se guardan en el celular" y contador "3 por sincronizar". Al terminar: "Todo sincronizado".
- El stock mostrado sin señal es el último conocido menos lo vendido localmente.
- Conflictos: si dos celulares venden lo último, gana el orden de llegada; el stock negativo se muestra como alerta al admin, no bloquea la venta ya hecha.
- Corregir una venta sin señal: se encola igual y se aplica al sincronizar.
- Informes, métricas, usuarios y recaudo requieren conexión (mostrar el estado "Sin conexión").

## Caché de consultas guardada en el celular (regla, 2-dic-2026)
- TanStack Query guarda su caché en `localStorage` (clave `morasul-cache`) como **JSON**. Un `Set`, `Map` o `Date` que devuelva un `queryFn` NO sobrevive: un `Set` queda como `{}` y `.has` revienta al reabrir la app. Un `queryFn` solo devuelve JSON simple (listas, objetos, números, textos); los `Set`/`Map` se arman al leer, con `useMemo`.
- Si cambia la FORMA de lo que guarda una consulta, se sube `VERSION_CACHE` en `src/main.tsx` (hoy `'v2'`): las cachés guardadas con otro número se descartan solas al abrir la app.
- Pasó con `Usuarios` (`ocultas: Set`): "Esta pantalla tuvo un problema — e.ocultas.has is not a function" al reabrir la pantalla.

## Versión nueva de la app (PWA)
- El service worker nuevo se activa solo (`skipWaiting` + `clientsClaim`); `src/components/AvisoActualizacion.tsx` lo registra, busca versiones nuevas al abrir, al volver a la app, al recuperar señal y cada 30 min, y muestra "Hay una versión nueva" con **Actualizar** (recarga) y **Después**. Nunca recarga sola.
- Una app instalada con una versión anterior a esta (sin aviso) se actualiza sola en segundo plano y toma el código nuevo la próxima vez que se abre o se recarga; el aviso solo aparece desde esta versión en adelante.
