import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import { AuthProvider } from './auth/AuthContext'
import { queryClient } from './lib/queryClient'
import { iniciarCola } from './lib/cola'
import App from './App'
import PantallaSegura from './components/PantallaSegura'
import AvisoActualizacion from './components/AvisoActualizacion'
import './index.css'

// Sube este número cuando cambie la FORMA de lo que guardan las consultas: las cachés guardadas con otro número se descartan solas.
// v1 (sin número): Usuarios guardaba un Set, que en JSON queda como {}.
const VERSION_CACHE = 'v2'
const persister = createSyncStoragePersister({ storage: window.localStorage, key: 'morasul-cache' })
iniciarCola()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={{ persister, maxAge: 1000 * 60 * 60 * 24 * 7, buster: VERSION_CACHE }}>
      <AuthProvider>
        <PantallaSegura nombre="app"><App /></PantallaSegura>
        <AvisoActualizacion />
      </AuthProvider>
    </PersistQueryClientProvider>
  </StrictMode>,
)
