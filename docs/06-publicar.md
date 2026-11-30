# Publicar en Vercel

Lo que ya está en el proyecto: `vercel.json` (todas las rutas van a `index.html`, cabecera `X-Robots-Tag: noindex`, sin caché para `sw.js`/`manifest`/`index.html`, caché larga para `/assets`), `<meta robots noindex>` y `public/robots.txt` (Disallow: /), íconos PWA de 192/512 y maskable, y `src/lib/supabase.ts` que lee `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` del entorno (si faltan, la app lo dice en vez de quedar en blanco). `.env` está en `.gitignore`.

## Pasos
1. En la carpeta del proyecto: `git init`, `git add .`, y ANTES de confirmar revisa que `.env` no está: `git ls-files | grep -i "^.env"` solo debe mostrar `.env.example`.
2. `git commit -m "Morasul Cream"`, crea un repositorio PRIVADO en GitHub y súbelo (`git remote add origin …`, `git push -u origin main`).
3. Vercel → Add New → Project → importa el repositorio. Framework: Vite (se detecta). Build: `npm run build`. Output: `dist`.
4. En esa misma pantalla, Environment Variables (Production, Preview y Development): `VITE_SUPABASE_URL` = `https://kzoxyeoavxfosctyaigz.supabase.co` y `VITE_SUPABASE_ANON_KEY` = la clave publishable de Supabase (Project Settings → API Keys). Las variables `VITE_` se incrustan al construir: si las cambias después, hay que volver a desplegar.
5. Deploy. Abre la dirección `https://…vercel.app`.
6. Supabase → Authentication → URL Configuration → Site URL = esa dirección de Vercel.
7. Comprobar: entrar con tu usuario; abrir `/ventas` y recargar (no debe dar 404); `curl -I https://TU-APP.vercel.app/` debe traer `x-robots-tag: noindex`.
8. En el celular (Chrome Android: menú → Instalar app; iPhone: Safari → Compartir → Añadir a pantalla de inicio). Abrirla desde el ícono, activar modo avión, registrar una venta y volver a tener señal: debe enviarse sola.
9. Cada actualización: `git push` y Vercel despliega solo; los celulares se actualizan al abrir la app (autoUpdate).
