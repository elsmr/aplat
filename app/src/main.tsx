import { createRoot } from 'react-dom/client'
import './look.css'
import 'virtual:kit.css'
import { moveBetweenPages } from './moving.ts'
import { Root } from './Root.tsx'

moveBetweenPages()
createRoot(document.getElementById('root')!).render(<Root />)
