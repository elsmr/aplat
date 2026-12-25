import { Badge, Button, Page, State } from 'etikit'
import { useDashboards, useScreens } from '../api.ts'
import { Choose, kept, Lost, Picture } from '../parts.tsx'
import { inOrder, isPretend, standingOf } from '../words.ts'
import type { Dashboard, Screen } from '../words.ts'

function Card({ screen, dashboards }: { screen: Screen, dashboards: readonly Dashboard[] | undefined }) {
  const { tone, label, advice } = standingOf(screen, dashboards)
  return (
    <li className="flex flex-col gap-4">
      <Picture screen={screen} />
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="min-w-0 font-heading text-lg wrap-anywhere"><a href={`/screens/${screen.id}`} className="link rounded-md">{screen.name}</a></h2>
          <Badge tone={tone}>{label}</Badge>
        </div>
        {advice && <p className="text-base text-muted-foreground">{advice}</p>}
      </div>
      <Choose screen={screen} dashboards={dashboards} />
      {isPretend(screen) && !screen.isOnline && <Button label="Open it in the browser" onClick={() => { window.open('/pretend') }} />}
    </li>
  )
}

export function ScreensPage() {
  const [screens, dashboards] = [useScreens(), useDashboards()]
  return (
    <Page title="Screens">
      <Lost queries={[screens, dashboards]} />
      <State query={kept(screens)} what="screens" empty={{ title: 'No screens yet', body: 'A screen appears here once it is in the settings of the server.' }}>
        {(all) => (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-x-8 gap-y-12">
            {inOrder(all, dashboards.data).map((screen) => <Card key={screen.id} screen={screen} dashboards={dashboards.data} />)}
          </ul>
        )}
      </State>
    </Page>
  )
}
