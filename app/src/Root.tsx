import { useEffect } from 'react'
import { App } from '@elsmr/aplat-design'
import { BASE, go } from './moving.ts'
import { AddScreenPage } from './pages/AddScreenPage.tsx'
import { BuildOnComputerPage, BuildPage, CreateOnComputerPage, CreatePage } from './pages/BuildPage.tsx'
import { ConfigurePage } from './pages/ConfigurePage.tsx'
import { DashboardPage } from './pages/DashboardPage.tsx'
import { DashboardsPage } from './pages/DashboardsPage.tsx'
import { ConnectPage } from './pages/ConnectPage.tsx'
import { DataPage } from './pages/DataPage.tsx'
import { InstallPage } from './pages/InstallPage.tsx'
import { ScreenPage } from './pages/ScreenPage.tsx'
import { ScreensPage } from './pages/ScreensPage.tsx'
import { SettingsPage } from './pages/SettingsPage.tsx'
import { AskedPage, MovedPage } from './pages/SharedPage.tsx'

const NAV = [{ label: 'Screens', href: './' }, { label: 'Dashboards', href: 'dashboards' }, { label: 'Data', href: 'data' }, { label: 'Settings', href: 'settings' }]
/** For an address that somebody kept from before. */
const movedTo = (path: string) => () => {
  useEffect(() => { void go(path, true) }, [])
  return null
}

export const Root = () => (
  <App
    nav={NAV} base={BASE}
    pages={{
      '/': ScreensPage, '/screens': ScreensPage, '/screens/add': AddScreenPage, '/screens/:id': ScreenPage,
      '/dashboards': DashboardsPage, '/dashboards/:id': DashboardPage, '/dashboards/:id/configure': ConfigurePage, '/dashboards/:id/build': BuildPage, '/dashboards/by/you': CreatePage, '/dashboards/by/computer': CreateOnComputerPage, '/dashboards/:id/computer': BuildOnComputerPage, '/dashboards/by/agent': movedTo('dashboards/by/you'),
      '/dashboards/by/others': InstallPage, '/dashboards/shared/:id': AskedPage, '/shared': MovedPage, '/shared/:id': MovedPage,
      '/data': DataPage, '/data/connect': ConnectPage, '/settings': SettingsPage, '/settings/:part': SettingsPage,
      '/devices': movedTo('settings/access'), '/aplat': movedTo('settings/backup'), '/report': movedTo('settings/report'),
    }}
  />
)
