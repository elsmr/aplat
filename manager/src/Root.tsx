import { App } from 'etikit'
import { LayoutDashboard, Tablet } from 'lucide-react'
import { DashboardPage } from './pages/DashboardPage.tsx'
import { DashboardsPage } from './pages/DashboardsPage.tsx'
import { ScreenPage } from './pages/ScreenPage.tsx'
import { ScreensPage } from './pages/ScreensPage.tsx'

export const Root = () => (
  <App
    product="My screens"
    mark={Tablet}
    nav={[{ label: 'Screens', href: '/', icon: Tablet }, { label: 'Dashboards', href: '/dashboards', icon: LayoutDashboard }]}
    pages={{ '/': ScreensPage, '/screens/:id': ScreenPage, '/dashboards': DashboardsPage, '/dashboards/:id': DashboardPage }}
  />
)
