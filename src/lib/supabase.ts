import { createClient } from '@supabase/supabase-js'

// Las dos variables se leen del entorno (.env local o variables de Vercel). Sin ellas la app no puede arrancar.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
if (!url || !key) {
  throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY. Defínelas en .env o en las variables de entorno de Vercel y vuelve a publicar.')
}

export const supabase = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'morasul-auth' } })
