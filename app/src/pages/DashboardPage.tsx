import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Alert, Ask, Button, columns, notify, Page, PageTitle, Screen as Drawn, Stage, State, Tabs, Talk } from 'aplat-design'
import { useParams } from 'wouter'
import { ask, PAPER, useCatalog, useChange, useConnections, useDashboards, useExamples, useRefresh, useScreens, useVersions, useWork } from '../api.ts'
import { drawingOf, noScreen } from '../hardware.ts'
import { go } from '../moving.ts'
import { Choices } from '../parts/Choices.tsx'
import { Command } from '../parts/Command.tsx'
import { Connect } from '../parts/Connect.tsx'
import { useAppNames } from '../parts/Examples.tsx'
import { kept, Lost } from '../parts/Lost.tsx'
import { useAskFor } from '../parts/Make.tsx'
import { More } from '../parts/More.tsx'
import { Preview } from '../parts/Preview.tsx'
import type { Shown, Told, Tried } from '../parts/Preview.tsx'
import { Try } from '../parts/Try.tsx'
import { Waits } from '../parts/Waits.tsx'
import { isAddress, listOf, missingIn, placeOf, shownOn, turnsOf, when } from '../words.ts'
import type { Answers, Dashboard, Example, Job, Screen, Takes, Turn, Uses } from '../words.ts'

const nameOfAgent = (by: string) => by.replace(/^claude-code$/, 'Claude Code')
const onNow = () => new URLSearchParams(location.search).get('on')

/** The apps that it cannot do without and that are not there, each to connect right here. */
function Missing({ takes }: { takes: Takes }) {
  const [catalog, connections, nameOf] = [useCatalog().data ?? [], useConnections().data, useAppNames()]
  const missing = connections ? missingIn(takes, connections) : []
  if (!missing.length) return null
  const [known, others] = [catalog.filter(({ id }) => missing.includes(id)), missing.filter((id) => !catalog.some((one) => one.id === id))]
  return (
    <div className="w-full">
      <p>It shows made-up data until you connect {listOf(missing.map(nameOf))}.</p>
      {known.map((app) => <Connect key={app.id} app={app} />)}
      {others.length > 0 && <p className="mt-2 text-muted-foreground">{listOf(others.map(nameOf))} {others.length === 1 ? 'is' : 'are'} not in the catalog. If it has an API or an MCP server, paste its address at <a href="/data" className="link">Data</a>.</p>}
    </div>
  )
}

/** What someone gives to their own agent. As soon as it starts, its steps are there instead. */
function HandOver({ job }: { job: Job }) {
  const hasAgent = Boolean(useWork().data?.agent)
  if (job.handOver === null) return null
  return (
    <div className="flex w-full flex-col items-start gap-3">
      <p>Give this to your coding agent. You see here what it does.</p>
      <Command text={job.handOver} />
      {!hasAgent && <p className="text-muted-foreground">Does it not know Aplat yet? <a href="/dashboards/by/agent" className="link">Connect it once</a>.</p>}
    </div>
  )
}

type StageProps = {
  name: string, moves: string, turns: readonly Turn[]
  /** Null while there is nothing to see. */
  shownOf: (turn: Turn) => Shown | null
  screens: readonly Screen[], uses: Uses, firstWay: string
  /** Below the newest turn. */
  children?: ReactNode
  onSay: (said: string, screen: string | undefined) => Promise<unknown>
  /** Puts the newest on a screen. */
  onShow?: (screen: Screen) => Promise<unknown>
  onBack?: (turn: Turn) => Promise<unknown>
  onStop?: () => unknown
  isOn: (screen: Screen) => boolean
  whereIs: (turn: Turn) => readonly string[]
}
/** One dashboard: what was asked on the left, and what each screen would show on the right. */
function OneDashboard({ name, moves, turns, shownOf, screens, uses, firstWay, children, onSay, onShow, onBack, onStop, isOn, whereIs }: StageProps) {
  const nameOf = useAppNames()
  const change = useChange()
  const last = turns.at(-1)!
  const [openId, open] = useState<string | null>(null)
  const [tried, tryIt] = useState<Tried>({ way: firstWay })
  const [told, setTold] = useState<Told | null>(null)
  const turn = turns.find(({ id }) => id === openId) ?? last
  const isLast = turn === last
  const shown = shownOf(turn)
  /** An agent may go on for a while, but what it saved can be on a screen already. */
  const hasNothingNew = Boolean(last.job) && !last.reply
  const hasData = Object.keys(uses).length > 0
  const isExample = shown?.version === null
  const all = screens.length ? [...screens].sort((a, b) => Number(b.id === onNow()) - Number(a.id === onNow())) : [{ ...noScreen, id: '' }]

  const choose = (next: Tried) => {
    tryIt(next)
    if (shown && !isExample && next.way !== 'live') void change(`dashboards/${shown.id}/way`, { way: next.way })
  }
  const send = async (said: string) => {
    if (isAddress(said)) return go('/data')
    await onSay(said, screens.length ? all[0].id : undefined)
    open(null)
  }
  const more = ({ id, name }: Pick<Screen, 'id' | 'name'>) => (
    <>
      {shown && hasData && !isExample && <Try tried={tried} madeUp={told && told.madeUp.map(nameOf)} isAll={Object.keys(uses).every((app) => told?.madeUp.includes(app))} onChange={choose} />}
      {id && <Button label={`Set up ${name}`} intent="quiet" href={`/screens/${id}`} />}
    </>
  )
  const whenOf = (one: Turn) => {
    const isSame = turns.some((other) => other !== one && other.version === one.version)
    const on = one.job && isSame ? [] : whereIs(one)
    return `${one.at === null ? '' : when(one.at)}${one.by && one.by !== 'Aplat' ? `, ${nameOfAgent(one.by)}` : ''}${on.length ? `, on ${listOf(on)} now` : ''}`
  }
  return (
    <Stage title={name}>
      <div className={columns}>
        <div className="contents min-h-0 md:flex md:flex-col md:gap-5">
          <PageTitle />
          <Talk
            open={turn.id} onOpen={open} className="max-md:order-3 md:flex-1"
            turns={turns.map((one) => ({
              id: one.id, said: one.said, when: whenOf(one), reply: one.reply ?? undefined, isWorking: Boolean(one.job?.by), steps: one.job?.steps,
              children: one !== last ? <>{onBack && <Button label="Go back to this" intent="primary" onClick={() => onBack(one).then(() => open(null))} />}<Button label="Stay with the newest" onClick={() => open(null)} /></>
                : one.job ? (one.job.by ? one.reply && <p>{one.reply}</p> : <HandOver job={one.job} />) : children,
            }))}
          />
          <Ask label="What should change?" send="Send" onSend={send} onStop={onStop} className="max-md:order-2" />
        </div>
        <Tabs
          label="Preview on" className="relative min-w-0 flex-col-reverse md:self-start"
          items={all.map((screen) => ({
            label: screen.name,
            content: (
              <div className="@container">
                {shown ? <Preview key={screen.id} shown={shown} screen={screen} tried={isExample ? { way: 'made-up' } : tried} moves={moves} nameOf={nameOf} onTold={setTold} />
                  : <div className="relative max-md:mx-auto w-fit"><Drawn screen={drawingOf(screen)} picture={PAPER} alt="" moves={moves} within={['100cqw', 'var(--high)']} /><p className="absolute inset-0 grid place-items-center p-[15%] text-center text-(--kit-housing)">It appears here as soon as your agent has something to show.</p></div>}
                <div className="flex min-h-11 items-center justify-end gap-x-6 max-lg:mt-3 lg:absolute lg:right-0 lg:bottom-0">
                  <div className="hidden items-center gap-x-6 xl:flex">{more(screen)}</div>
                  {!shown || !onShow || hasNothingNew || !isLast ? null : !screens.length ? <Button label="Add a screen" intent="primary" href="/screens/add" />
                    : isOn(screen as Screen) ? <p className="text-muted-foreground">On {screen.name} now</p> : <Button label={`Show on ${screen.name}`} intent="primary" onClick={() => onShow(screen as Screen)} />}
                </div>
                <div className="flex min-h-11 flex-wrap items-start justify-between gap-x-6 lg:absolute lg:inset-x-0 lg:top-full xl:hidden">{more(screen)}</div>
              </div>
            ),
          }))}
        />
      </div>
    </Stage>
  )
}

const Loading = ({ query, what }: { query: { data: unknown, error: Error | null, isPending: boolean, refetch: () => unknown }, what: string }) =>
  <Page title="Dashboard"><State query={{ ...query, data: undefined, ...(query.data ? { error: new Error(`There is no such ${what}.`), isPending: false } : {}) }} what={what}>{() => null}</State></Page>

function Known({ dashboard }: { dashboard: Dashboard }) {
  const { id, name, uses, problem, trouble, wantsMore, way, from } = dashboard
  const [versions, work, screens, dashboards] = [useVersions(id), useWork(), useScreens().data, useDashboards()]
  const [openChoice, setOpenChoice] = useState<string | null>(null)
  const [change, refresh, askFor] = [useChange(), useRefresh(), useAskFor()]
  const job = work.data?.jobs.findLast((one) => one.dashboard === id && !one.isOver) ?? null
  const newest = versions.data?.[0]?.version ?? null
  // Each step of an agent can be a new version, with other choices.
  useEffect(() => { void versions.refetch(); void dashboards.refetch() }, [job?.steps.length, job?.id])
  if (!versions.data || !screens) return <Loading query={kept(versions)} what="dashboard" />
  const on = screens.filter((screen) => screen.dashboards.includes(id)).map((screen) => screen.name)
  /** The kit leaves a message with an action open, so this closes it. */
  const undo = (event?: MouseEvent) => {
    const message = (event?.currentTarget as Element | undefined)?.closest('[data-slot=toast]')
    message?.querySelector<HTMLElement>('[data-slot=toast-close]')?.click()
    change(`dashboards/${id}/put-back`).catch(({ message }: Error) => notify(`${name} is not back`, { body: message }))
  }
  const remove = async () => {
    await ask(`dashboards/${id}`, {}, 'DELETE')
    // Away first, because here there is nothing left to ask for.
    await go('/dashboards', true)
    void refresh()
    void notify(`${name} is deleted`, { action: { label: 'Undo', onClick: undo } })
  }
  const turns = turnsOf(versions.data, job)
  if (!turns.length) return <Loading query={{ ...versions, data: true }} what="dashboard" />
  return (
    <>
      <Lost queries={[versions]} />
      <OneDashboard
        name={name} moves={`dashboard-${id}`} turns={turns} screens={screens} uses={uses} firstWay={way}
        shownOf={({ version }) => (version ? { id, version } : null)}
        isOn={(screen) => screen.dashboard === id && screen.olderVersion === null} whereIs={({ version }) => shownOn(screens, id, version, newest)}
        onSay={(said, screen) => askFor(said, { dashboard: id, screen })}
        onShow={(screen) => change(`screens/${screen.id}`, { dashboard: id })}
        onBack={({ version }) => change(`dashboards/${id}/back`, { version: newest, to: version, keep: true })}
        onStop={job ? () => change(`work/${job.id}`, {}, 'DELETE') : undefined}
      >
        {problem ? <Alert tone="danger" title={problem} body="No screen can show the newest version. Go back to an older one." /> : trouble && <Alert tone="warning" title={trouble} action={{ label: 'Make a report', href: '/settings/report' }} />}
        {wantsMore && <Alert title="It asks for more than you said yes to" body="It goes on without that until you say yes." action={{ label: 'See what it asks', href: `/dashboards/shared/${id}` }} />}
        <Missing takes={dashboard} />
        <Waits dashboard={dashboard} />
        {newest && Object.keys(dashboard.choices).length > 0 && <Choices key={newest} dashboard={id} version={newest} open={openChoice} onOpen={setOpenChoice} />}
        <More takes={dashboard} dashboard={dashboard} />
        {from && <p className="text-muted-foreground">From <a href={from.address} target="_blank" rel="noreferrer" className="link">{placeOf(from).name}</a>{placeOf(from).rest}</p>}
        {!problem && <Button label="Share it" intent="quiet" href={`/dashboards/${id}/share`} />}
        <Button label={`Delete ${name}`} intent="quiet" confirm={`${on.length ? `It goes off ${listOf(on)}. ` : ''}Its versions stay, so you can put it back.`} onClick={remove} />
      </OneDashboard>
    </>
  )
}

export function DashboardPage() {
  const { id } = useParams<{ id: string }>()
  const dashboards = useDashboards()
  const found = dashboards.data?.find((one) => one.id === id)
  return found ? <Known key={id} dashboard={found} /> : <Loading query={kept(dashboards)} what="dashboard" />
}

function FromExample({ example }: { example: Example }) {
  const { id, name, about, uses, ask: said } = example
  const screens = useScreens().data
  const [change, askFor] = [useChange(), useAskFor()]
  if (!screens) return null
  /** It becomes a dashboard of this home only when someone does something with it. */
  const keep = () => change<Answers['POST dashboards']>('dashboards', { example: id })
  const open = (dashboard: string, screen: string | undefined) => go(`/dashboards/${dashboard}${screen ? `?on=${screen}` : ''}`, true)
  return (
    <OneDashboard
      name={name} moves={`example-${id}`} screens={screens} uses={uses} firstWay="made-up"
      turns={[{ id, version: null, said, at: null, by: null, reply: about, job: null }]} shownOf={() => ({ id, version: null })} isOn={() => false} whereIs={() => []}
      onSay={async (words, screen) => { const { id: dashboard } = await keep(); await askFor(words, { dashboard, screen }); void open(dashboard, screen) }}
      onShow={async (screen) => { const { id: dashboard } = await keep(); await change(`screens/${screen.id}`, { dashboard }); void open(dashboard, screen.id) }}
    >
      <Button label="Keep it" onClick={async () => { const { id: dashboard } = await keep(); void open(dashboard, onNow() ?? undefined) }} />
      <Missing takes={example} />
      <More takes={example} />
    </OneDashboard>
  )
}
export function ExamplePage() {
  const { id } = useParams<{ id: string }>()
  const examples = useExamples()
  const found = examples.data?.find((one) => one.id === id)
  return found ? <FromExample example={found} /> : <Loading query={examples} what="example" />
}

/** Something new that was asked for. As soon as an agent wrote it, its own page takes over. */
export function NewDashboardPage() {
  const { id } = useParams<{ id: string }>()
  const [screens, change, askFor] = [useScreens().data, useChange(), useAskFor()]
  const work = useWork()
  const job = work.data?.jobs.find((one) => one.id === id)
  const dashboards = useDashboards()
  const isThere = Boolean(job?.dashboard && dashboards.data?.some((one) => one.id === job.dashboard))
  useEffect(() => { if (job?.dashboard && !isThere) void dashboards.refetch() }, [job?.dashboard, job?.steps.length, isThere])
  useEffect(() => { if (isThere) void go(`/dashboards/${job!.dashboard}${job!.screen ? `?on=${job!.screen}` : ''}`, true) }, [isThere])
  if (!job || !screens) return <Loading query={work} what="request" />
  const isWaiting = !job.isOver
  return (
    <OneDashboard
      name="Something new" moves="new" screens={screens} uses={{}} firstWay="look" isOn={() => false} whereIs={() => []} shownOf={() => null}
      turns={[{ id: job.id, version: null, said: job.said ?? '', at: job.startedAt, by: job.by, reply: isWaiting ? null : 'Nobody works on this any more. Nothing was made.', job: isWaiting ? job : null }]}
      onSay={async (said, screen) => { const next = await askFor(said, { screen }); void go(`/dashboards/new/${next.id}`, true) }}
      onStop={isWaiting ? () => change(`work/${job.id}`, {}, 'DELETE').then(() => go('/dashboards', true)) : undefined}
    >
      <Button label="Ask for it again" intent="primary" onClick={async () => { const next = await askFor(job.said!, { screen: job.screen ?? undefined }); void go(`/dashboards/new/${next.id}`, true) }} />
    </OneDashboard>
  )
}
