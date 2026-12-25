import { App } from 'etikit'
import { LayoutDashboard, Plug, Tablet } from 'lucide-react'
import { AddConnectionPage } from './pages/AddConnectionPage.tsx'
import { ConnectionPage } from './pages/ConnectionPage.tsx'
import { ConnectionsPage } from './pages/ConnectionsPage.tsx'
import { DashboardPage } from './pages/DashboardPage.tsx'
import { DashboardsPage } from './pages/DashboardsPage.tsx'
import { ScreenPage } from './pages/ScreenPage.tsx'
import { ScreensPage } from './pages/ScreensPage.tsx'

export const Root = () => (
  <App
    product="My screens"
    mark={Tablet}
    nav={[{ label: 'Screens', href: '/', icon: Tablet }, { label: 'Dashboards', href: '/dashboards', icon: LayoutDashboard }, { label: 'Connections', href: '/connections', icon: Plug }]}
    pages={{
      '/': ScreensPage, '/screens/:id': ScreenPage, '/dashboards': DashboardsPage, '/dashboards/:id': DashboardPage,
      '/connections': ConnectionsPage, '/connections/:name': ConnectionPage, '/connections/add/:kind': AddConnectionPage,
    }}
  />
)
