import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import './look.css'
import { moveBetweenPages } from './moving.ts'
import { Root } from './Root.tsx'

const client = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } })

moveBetweenPages()
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><Root /></QueryClientProvider>)
