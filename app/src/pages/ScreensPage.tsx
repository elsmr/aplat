import { Alert, Button, Icon, Main, Page, PageTitle, Shelf, State } from 'aplat-design'
import { useAplat, useDashboards, useGlass, useNear, useNewest, useScreens } from '../api.ts'
import cat from '../cat.png'
import paper from '../cat-paper.png'
import { drawingOf } from '../hardware.ts'
import { Help } from '../parts/Help.tsx'
import { kept, Lost } from '../parts/Lost.tsx'
import { awayOf, isWrong, showsOf } from '../words.ts'
import type { Dashboard, Screen } from '../words.ts'

/** The cat of the Home dashboard. Its paper hides what is behind it. */
const Cat = () => (
  <span aria-hidden className="absolute right-8.5 bottom-[calc(100%-31px)] block aspect-[270/212] w-52.5">
    {[[paper, 'bg-background'], [cat, 'bg-foreground']].map(([shape, colour]) => <span key={shape} style={{ mask: `url("${shape}") center / 100% 100%` }} className={`absolute inset-0 ${colour}`} />)}
  </span>
)
/** The first visit. */
function NoScreens() {
  const isNear = Boolean(useNear().data?.strangers.length)
  return (
    <Main title="No screens yet" className="mx-auto w-full max-w-(--kit-max-width) p-4 md:px-(--pad)">
      <div className="relative mx-auto mt-[clamp(8.125rem,22svh,13.125rem)] grid max-w-155 justify-items-center gap-3.5 rounded-xl border-2 border-dashed border-input px-6.5 pt-16 pb-14 text-center">
        <Cat />
        <PageTitle />
        <p className="max-w-[34ch] text-balance text-muted-foreground">{isNear ? 'There is a TRMNL on your network that wants to come in.' : 'Add an e-ink screen, and your home appears on it.'}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Button label={isNear ? 'Add the TRMNL' : 'Add a screen'} icon="add" intent="primary" href={isNear ? 'screens/add?near' : 'screens/add'} />
          {isNear && <Button label="Another screen" href="screens/add" />}
        </div>
        <p className="text-xs"><a href="dashboards" className="link">Look at the dashboards first</a></p>
      </div>
    </Main>
  )
}

const Battery = ({ battery }: Pick<Screen, 'battery'>) => (battery && battery.percent !== null && battery.power !== 'none' ? <><Icon name="battery" /><span className="sr-only">Battery</span>{battery.percent}%</> : null)

function Screens({ screens, dashboards }: { screens: readonly Screen[], dashboards: readonly Dashboard[] }) {
  const pictures = useGlass(screens)
  return (
    <Page title="Screens" actions={<Button label="Add a screen" icon="add" intent="primary" href="screens/add" />}>
      <Shelf screens={screens.map((screen, i) => ({ screen: drawingOf(screen), picture: pictures[i], href: `screens/${screen.id}`, moves: `screen-${screen.id}`, says: awayOf(screen) ?? showsOf(screen, dashboards), more: <Battery battery={screen.battery} /> }))} />
      {screens.some(isWrong) && <Help />}
    </Page>
  )
}

export function ScreensPage() {
  const [screens, dashboards, newest, aplat] = [useScreens(), useDashboards(), useNewest().data?.newest, useAplat().data]
  if (!screens.data) return <Page title="Screens"><State query={screens} what="screens">{() => null}</State></Page>
  return (
    <>
      <Lost queries={[kept(screens), screens]} />
      {newest && aplat && !aplat.isApp && <Alert title={`Aplat ${newest} is there`} action={{ label: 'See how to get it', href: 'settings/about' }} className="mx-auto w-full max-w-(--kit-max-width)" />}
      {screens.data.length ? <Screens screens={screens.data} dashboards={dashboards.data ?? []} /> : <NoScreens />}
    </>
  )
}
