import { App } from 'aplat-design'
import { AddScreenPage } from './pages/AddScreenPage.tsx'
import { AgentPage } from './pages/AgentPage.tsx'
import { AplatPage } from './pages/AplatPage.tsx'
import { DashboardPage, ExamplePage, NewDashboardPage } from './pages/DashboardPage.tsx'
import { DashboardsPage } from './pages/DashboardsPage.tsx'
import { DataPage } from './pages/DataPage.tsx'
import { DevicesPage } from './pages/DevicesPage.tsx'
import { ReportPage } from './pages/ReportPage.tsx'
import { ScreenPage } from './pages/ScreenPage.tsx'
import { ScreensPage } from './pages/ScreensPage.tsx'
import { AskedPage, MovedPage, SharedPage } from './pages/SharedPage.tsx'
import { SharePage } from './pages/SharePage.tsx'

const NAV = [{ label: 'Screens', href: '/' }, { label: 'Dashboards', href: '/dashboards' }, { label: 'Data', href: '/data' }]

export const Root = () => (
  <App
    nav={NAV} aside={[{ label: 'Who has access', href: '/devices' }, { label: 'Copies and updates', href: '/aplat' }, { label: 'Something is wrong', href: '/report' }]}
    pages={{
      '/': ScreensPage, '/screens': ScreensPage, '/screens/add': AddScreenPage, '/screens/:id': ScreenPage,
      '/dashboards': DashboardsPage, '/dashboards/:id': DashboardPage, '/dashboards/:id/share': SharePage, '/dashboards/example/:id': ExamplePage, '/dashboards/new/:id': NewDashboardPage, '/dashboards/by/agent': AgentPage,
      '/dashboards/by/others': SharedPage, '/dashboards/shared/:id': AskedPage, '/shared': MovedPage, '/shared/:id': MovedPage,
      '/data': DataPage, '/devices': DevicesPage, '/aplat': AplatPage, '/report': ReportPage,
    }}
  />
)
