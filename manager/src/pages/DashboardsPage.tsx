import { List, Page } from 'etikit'
import { useDashboards, useScreens } from '../api.ts'
import { kept, Lost } from '../parts.tsx'
import { shownOn, statusOf } from '../words.ts'

export function DashboardsPage() {
  const [screens, dashboards] = [useScreens(), useDashboards()]
  return (
    <Page title="Dashboards">
      <Lost queries={[screens, dashboards]} />
      <List
        label="dashboards"
        query={kept(dashboards)}
        empty={{ title: 'No dashboards yet', body: 'A dashboard is what a screen shows. It appears here once it is saved on the server.' }}
        item={(dashboard) => ({
          title: dashboard.name,
          href: `/dashboards/${dashboard.id}`,
          body: screens.data && shownOn(dashboard.id, screens.data),
          status: statusOf(dashboard),
        })}
      />
    </Page>
  )
}
