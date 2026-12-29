import { useEffect } from 'react'
import { App } from 'aplat-design'
import { go } from './moving.ts'
import { AddScreenPage } from './pages/AddScreenPage.tsx'
import { AgentPage } from './pages/AgentPage.tsx'
import { DashboardPage, ExamplePage, NewDashboardPage } from './pages/DashboardPage.tsx'
import { DashboardsPage } from './pages/DashboardsPage.tsx'
import { DataPage } from './pages/DataPage.tsx'
import { InstallPage } from './pages/InstallPage.tsx'
import { ScreenPage } from './pages/ScreenPage.tsx'
import { ScreensPage } from './pages/ScreensPage.tsx'
import { SettingsPage } from './pages/SettingsPage.tsx'
import { AskedPage, MovedPage } from './pages/SharedPage.tsx'
import { SharePage } from './pages/SharePage.tsx'

const NAV = [{ label: 'Screens', href: '/' }, { label: 'Dashboards', href: '/dashboards' }, { label: 'Data', href: '/data' }, { label: 'Settings', href: '/settings' }]
/** For an address that somebody kept from before. */
const movedTo = (path: string) => () => {
  useEffect(() => { void go(path, true) }, [])
  return null
}

export const Root = () => (
  <App
    nav={NAV}
    pages={{
      '/': ScreensPage, '/screens': ScreensPage, '/screens/add': AddScreenPage, '/screens/:id': ScreenPage,
      '/dashboards': DashboardsPage, '/dashboards/:id': DashboardPage, '/dashboards/:id/share': SharePage, '/dashboards/example/:id': ExamplePage, '/dashboards/new/:id': NewDashboardPage, '/dashboards/by/agent': AgentPage,
      '/dashboards/by/others': InstallPage, '/dashboards/shared/:id': AskedPage, '/shared': MovedPage, '/shared/:id': MovedPage,
      '/data': DataPage, '/settings': SettingsPage, '/settings/:part': SettingsPage,
      '/devices': movedTo('/settings/access'), '/aplat': movedTo('/settings/backup'), '/report': movedTo('/settings/report'),
    }}
  />
)
