import { createRoot } from 'react-dom/client'
import { App } from '../components/index.ts'
import { Kit, OneScreen, OneStage } from './Kit.tsx'
import './page.css'

createRoot(document.getElementById('root')!).render(<App nav={[{ label: 'Kit', href: '/' }]} pages={{ '/': Kit, '/screens/add': OneStage, '/screens/:id': OneScreen }} />)
