# Diseño

Fuente de verdad: `design/*.dc.html` (cada archivo es una pantalla, 390×844; `PanelAncho` y `Roles` son de escritorio). `design/canvas.json` dice cómo estaban ordenadas en el lienzo. Se pueden abrir en un navegador desde el artefacto publicado: https://claude.ai/artifact/Tu4nnUY8AMXUaPFpkH3sjP

## Mapa pantalla → archivo
| Pantalla | Archivo |
|---|---|
| Iniciar sesión / Sin permiso | Login, SinPermiso |
| Panel | Main (ancho: PanelAncho) |
| Ventas (Vender + Historial, cobrar, fiado, corregir) | Ventas |
| Producción (tandas, lotes, búsqueda, texto de la bolsa) | Produccion |
| Envíos | Envios |
| Pedidos (hacer, por despachar, historial) | Pedidos |
| Gastos (Registrar + Historial, detalle, editar/anular) | Gastos |
| Deudas | Deudas |
| Recaudo | Recaudo |
| Conteo del viernes | Conteo |
| Historial de correcciones | Historial |
| Métricas | Metricas |
| Informe quincenal | Informe |
| Usuarios y permisos | Usuarios |
| Más (menú por rol) | Mas |
| Alertas (campana) | Alertas |
| Estados: sin señal, vacío, cargando, error | Estados |
| Roles y permisos | Roles |
| Glifos de fruta | Glyph |

## Tokens
- Morado marca `#4A388E`, fondo `#E8ECF2`, lila `#CDC6E4`, morado claro `#E8E4F6`, texto `#2B2152`, texto secundario `#5B5280`, divisor `#ECE9F5`.
- Éxito `#2E7D1E` sobre `#DDF0C2`. Aviso `#7A4A00` sobre `#FFF1D6`. Error `#B23A1E` / `#8C1D18` sobre `#FDE0DD`.
- Fuentes: Fredoka (títulos y números) y Nunito (texto). Logo: `/_blob/afddee0bcc6bb2d3a2feb8f5f5cb769f` (pedir el archivo a Sebas; usar `public/logo.png`).
- Radios: tarjetas 24, botones 20, chips 999. Texto mínimo 13 px, botones mínimo 44 px, botón principal 56–60 px.
- Colores de sabor (fondo / fruta / hoja / oscuro): Feijoa `#DDF0C2/#8DC63F/#4A7A1E/#4F7F1A`; Guanábana `#FBFAF2/#CFD3BC/#7C8A6C/#7C8A6C` (blanco crema con borde); Limón `#BFD9A8/#2F7D32/#1F5A22/#1F6B2A`; Mango `#FFD3C2/#F26B4E/#4F7F2C/#C2442B`; Maracuyá `#FFF1A0/#F0BE12/#6F8A24/#8A6A00`; Mora `#DCCBF2/#6A2FB8/#4F7F2C/#4B1F8A`; Naranja `#FFD9B0/#F58220/#4F7F2C/#B85A00`; Queso `#E8BFC9/#F3C649/#8B1E3F/#7B1631`.
- Los glifos de fruta (óvalo, limón, mango, redonda, racimo, cuña) están en `Glyph.dc.html` como SVG.

## Responsive
Móvil primero (barra de abajo). En pantallas anchas (≥1024 px): menú lateral de 250 px + contenido en columnas, como `PanelAncho`. Las demás secciones reutilizan ese marco.

## Barras fijas de abajo (regla, 2-dic-2026)
- En el celular la barra de navegación (84 px) está fija abajo. Cualquier barra fija propia de una pantalla (botón grande "Registrar…", "Nuevo usuario") va con `fixed inset-x-0 bottom-[84px] z-10 … lg:bottom-0 lg:left-[250px]`. Con `bottom-0` queda COMPLETAMENTE TAPADA por la navegación: el toque cae en otra pestaña (pasó con "Nuevo usuario" en Usuarios).
- Las hojas (`Hoja`) se levantan solas cuando sale el teclado (usan `visualViewport`), y los botones de acción de un formulario van en un pie fijo (`sticky bottom-0`) para que no queden bajo el teclado.
- Las pruebas de pantalla deben usar TOQUES REALES (coordenadas + `elementFromPoint`), no `.click()` por código: un clic por código no detecta que algo tape el botón.
