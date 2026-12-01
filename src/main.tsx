import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import { AuthProvider } from './auth/AuthContext'
import { queryClient } from './lib/queryClient'
import { iniciarCola } from './lib/cola'
import App from './App'
import PantallaSegura from './components/PantallaSegura'
import './index.css'

const persister = createSyncStoragePersister({ storage: window.localStorage, key: 'morasul-cache' })
iniciarCola()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={{ persister, maxAge: 1000 * 60 * 60 * 24 * 7 }}>
      <AuthProvider>
        <PantallaSegura nombre="app"><App /></PantallaSegura>
      </AuthProvider>
    </PersistQueryClientProvider>
  </StrictMode>,
)
