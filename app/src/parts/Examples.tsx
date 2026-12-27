import { ExampleCard, Section, State } from 'aplat-design'
import { useCatalog, useConnections, useDrawing, useExamples, useScreens } from '../api.ts'
import { noScreen } from '../hardware.ts'
import { logoOf } from '../logos.ts'
import { go } from '../moving.ts'
import { byReady } from '../words.ts'
import type { Example, Screen, Uses } from '../words.ts'

/** What people call the apps that a dashboard uses. */
export const useAppNames = () => {
  const [catalog, connections] = [useCatalog(), useConnections()]
  return (id: string) => connections.data?.find((one) => one.id === id)?.title ?? catalog.data?.find((one) => one.id === id)?.name ?? { 'google-calendar': 'Google Calendar' }[id] ?? id
}

function Card({ example, shape, on }: { example: Example, shape: Pick<Screen, 'panel'>, on?: string }) {
  const nameOf = useAppNames()
  const picture = useDrawing(`_example.${example.id}`, shape.panel)
  const needsOf = (uses: Uses) => Object.keys(uses).map((id) => ({ name: nameOf(id), logo: logoOf(id) }))
  return <ExampleCard title={example.name} body={example.ask} picture={picture} needs={needsOf(example.uses)} moves={`example-${example.id}`} onClick={() => go(`/dashboards/example/${example.id}${on ? `?on=${on}` : ''}`)} />
}

/** Dashboards to start from, drawn for the screen that someone has. What works at once comes first. */
export function Examples({ title, screen }: { title: string, screen?: Screen }) {
  const [examples, screens, connections] = [useExamples(), useScreens(), useConnections()]
  const shape = screen ?? screens.data?.[0] ?? noScreen
  const isTall = shape.panel.height > shape.panel.width
  return (
    <Section title={title}>
      <State query={examples} what="examples" lines={4}>
        {(all) => (
          <ul aria-label="Examples" className={isTall ? 'grid grid-cols-2 gap-x-7.5 gap-y-9.5 sm:grid-cols-4 lg:grid-cols-5' : 'grid gap-x-7.5 gap-y-9.5 sm:grid-cols-2 lg:grid-cols-4'}>
            {screens.data && byReady(all, connections.data ?? []).map((example) => <li key={example.id}><Card example={example} shape={shape} on={screen?.id} /></li>)}
          </ul>
        )}
      </State>
    </Section>
  )
}
