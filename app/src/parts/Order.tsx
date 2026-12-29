import { Button, Section, Segmented } from 'aplat-design'
import { useChange, useDrawing } from '../api.ts'
import { deviceOf } from '../hardware.ts'
import type { Dashboard, Screen } from '../words.ts'

const TURNS = [{ value: '0', label: 'By hand' }, { value: '10', label: 'Every 10 minutes' }, { value: '30', label: 'Every half hour' }, { value: '60', label: 'Every hour' }]

function One({ screen, id, dashboard, i }: { screen: Screen, id: string, dashboard: Dashboard | undefined, i: number }) {
  const change = useChange()
  const picture = useDrawing(dashboard ? `${dashboard.version}.${id}` : null, screen.panel)
  const all = screen.dashboards
  const name = dashboard?.name ?? id
  const become = (dashboards: string[]) => change(`screens/${screen.id}`, { dashboards })
  const isOnIt = screen.dashboard === id
  return (
    <li className="flex min-h-18 items-center gap-x-4 border-b py-3 max-sm:flex-wrap">
      <img src={picture} alt="" style={{ aspectRatio: `${screen.panel.width}/${screen.panel.height}` }} className="h-14 rounded-sm bg-poster-foreground ring-1 ring-border" />
      <div className="min-w-0 flex-1 leading-snug"><p className="font-medium">{name}</p><p className="text-[0.94em] text-muted-foreground">{isOnIt ? 'On it now' : `Number ${i + 1}`}</p></div>
      <div className="flex flex-wrap justify-end gap-x-5.5 max-sm:w-full max-sm:justify-start">
        {!isOnIt && <Button label="Show" onClick={() => change(`screens/${screen.id}`, { dashboard: id })} />}
        {i > 0 && <Button label="Move up" intent="quiet" onClick={() => become(all.toSpliced(i, 1).toSpliced(i - 1, 0, id))} />}
        {all.length > 1 && <Button label="Take off" intent="quiet" onClick={() => become(all.toSpliced(i, 1))} />}
        <Button label="Change" intent="quiet" href={`/dashboards/${id}?on=${screen.id}`} />
      </div>
    </li>
  )
}

/** All dashboards of a screen, in the order in which they turn. */
export function Order({ screen, dashboards }: { screen: Screen, dashboards: readonly Dashboard[] }) {
  const change = useChange()
  const { id, turns } = screen
  const { parts } = deviceOf(screen)
  const others = dashboards.filter((one) => !one.problem && !screen.dashboards.includes(one.id))
  const every = turns && 'every' in turns ? String(turns.every) : '0'
  const options = turns && 'from' in turns ? [...TURNS, { value: 'from', label: 'At times of the day' }] : TURNS.some(({ value }) => value === every) ? TURNS : [...TURNS, { value: every, label: `Every ${every} minutes` }]
  return (
    <Section title={`On ${screen.name}`} body={screen.dashboards.length > 1 && parts.some((part) => part.kind === 'button' && part.id === 'right') ? 'Its left and right button, or two fingers, go to the next one.' : undefined}>
      <ol>{screen.dashboards.map((one, i) => <One key={one} id={one} i={i} screen={screen} dashboard={dashboards.find((dashboard) => dashboard.id === one)} />)}</ol>
      {screen.dashboards.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-5.5 gap-y-2">
          <span>It turns</span>
          <Segmented label="It turns" className="max-sm:flex-wrap" options={options} value={turns && 'from' in turns ? 'from' : every} onChange={(value) => { if (value !== 'from') void change(`screens/${id}`, { turns: value === '0' ? null : { every: Number(value) } }) }} />
        </div>
      )}
      {others.length > 0 && <div className="flex flex-wrap items-center gap-x-5.5 gap-y-1"><span className="text-muted-foreground">Add</span>{others.map((one) => <Button key={one.id} label={one.name} onClick={() => change(`screens/${id}`, { dashboards: [...screen.dashboards, one.id] })} />)}</div>}
    </Section>
  )
}
