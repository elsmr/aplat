import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Icon, Page, Screen as Drawn, State, Steps, StepsLoading, notify } from '@elsmr/aplat-design'
import type { IconName } from '@elsmr/aplat-design'
import { cn } from 'cn'
import { ask, useAddress, useDashboards, useDrawing, useScreens, useWork } from '../api.ts'
import { DEV, NEW, PUSH, SKILLS, create, get, install, login, show } from '../commands.ts'
import { drawingOf, noScreen } from '../hardware.ts'
import { useKind } from '../kinds.ts'
import type { Kind } from '../kinds.ts'
import { Terminal, Words, copy } from '../parts/Command.tsx'
import { keptWith } from '../parts/Lost.tsx'
import type { Answers, Dashboard, Job, Screen } from '../words.ts'
import { WithDashboard } from './DashboardPage.tsx'

const IDEAS = [['Clock', 'a quiet clock that says when the washing is done'], ['Family week', 'the week of the whole family'], ['Bins', 'when the bins go out, large, the evening before']] as const

/** The last thing that an agent did since this page was opened, or is doing now: to this dashboard, or to a new one. */
const useJob = (id: string | undefined): Job | null => {
  const jobs = useWork().data?.jobs
  const [before, remember] = useState<readonly string[]>()
  useEffect(() => { if (jobs && !before) remember(jobs.filter(({ isOver }) => isOver).map((one) => one.id)) }, [jobs])
  return jobs?.findLast((one) => before && !before.includes(one.id) && (!id || one.dashboard === id)) ?? null
}
function Watch({ job }: { job: Job | null }) {
  const agent = useWork().data?.agent
  const says = job ? `${job.by} ${job.isOver ? 'is done' : 'is at work'}` : agent ? `${agent.name} is connected` : 'Waiting for your agent'
  return (
    <div role="status" className="flex flex-col gap-1.5 text-xs">
      <p className="flex items-center gap-3"><span aria-hidden className={cn('size-2.5 rounded-full bg-foreground', job?.isOver || (agent && !job) ? '' : 'animate-pulse')} />{says}</p>
      {job && <ul className="ml-5.5 flex flex-col gap-0.5 text-muted-foreground">{job.steps.map((step, i) => <li key={`${i} ${step}`} className={cn(!job.isOver && i === job.steps.length - 1 && 'text-foreground')}>{step}</li>)}</ul>}
    </div>
  )
}

const isFor = (dashboard: Dashboard | undefined, idea: string) => (dashboard ? `Then change my dashboard “${dashboard.name}”: ` : `Then make a dashboard: ${idea}`)
function WithAgent({ dashboard, job, screens }: { dashboard?: Dashboard, job: Job | null, screens: readonly Screen[] }) {
  const [idea, choose] = useState('')
  const address = `${useAddress()}/mcp`
  /** Seen only on this page. Also at localhost: through Docker an agent on the same computer comes from another one. */
  const [key, setKey] = useState<string>()
  const last = isFor(dashboard, idea)
  const headerWith = (one = '…') => `Authorization: Bearer ${one}`
  const wordsWith = (one: string) => [`Connect to my Aplat over MCP: ${address}`, `With this header: ${headerWith(one)}`, last].join('\n')
  const give = async () => {
    const one = key ?? (await ask<Answers['POST devices']>('devices', { name: 'Coding agent' })).key
    setKey(one)
    // Some browsers only copy right after a press, and not when a key had to be made first.
    await copy(wordsWith(one)).then(() => notify('Copied'), () => notify('Your browser did not copy it', { body: 'The words are whole now. Copy them there.' }))
  }
  return (
    <>
      <Steps items={[
        { title: 'Give this to your agent', content: (
          <>
            <Words name="for your agent" text={key ? wordsWith(key) : null}>Connect to my Aplat over MCP: <b>{address}</b>{'\n'}With this header: <b>{headerWith(key)}</b>{'\n'}{last}</Words>
            <Button label="Copy for your agent" icon="copy" intent="primary" onClick={give} />
            {!dashboard && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground">Ideas</span>{IDEAS.map(([name, words]) => <button key={name} type="button" aria-pressed={idea === words} onClick={() => choose(idea === words ? '' : words)} className="h-8 rounded-full border border-input px-3.25 text-[0.875rem] font-medium hover:bg-(--kit-selected) aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">{name}</button>)}</div>}
          </>
        ) },
        { title: 'Watch it here', content: <Watch job={job} /> },
        { title: 'Ask it to put it on a screen', content: screens.length ? <p className="text-xs text-muted-foreground">“Show it on {screens[0].name}.”</p> : <Button label="Add a screen" icon="add" href="screens/add" /> },
      ]} />
      <details className="border-t pt-4"><summary className="cursor-pointer font-medium">Set it up by hand</summary>
        <div className="flex flex-col gap-4 pt-3.5 text-xs">
          <div className="flex flex-col gap-1.5">Address for MCP<Words name="the address" text={address}><b>{address}</b></Words></div>
          <div className="flex flex-col gap-1.5">{key ? 'Its key, as a header' : 'Its key, as a header. “Copy for your agent” makes it'}<Words name="the key" text={key ? headerWith(key) : null}><b>{headerWith(key)}</b></Words></div>
        </div>
      </details>
    </>
  )
}

const Hint = ({ icon, title, body, children }: { icon: IconName, title: string, body: string, children: ReactNode }) => (
  <div className="flex gap-4 border-t pt-5"><span className="grid w-7.5 shrink-0 justify-center pt-0.75"><Icon name={icon} /></span><div className="flex min-w-0 flex-1 flex-col gap-2.5"><div><h2 className="font-medium">{title}</h2><p className="text-xs text-muted-foreground">{body}</p></div>{children}</div></div>
)
function OnComputer({ dashboard, dashboards, screens }: { dashboard?: Dashboard, dashboards: readonly Dashboard[], screens: readonly Screen[] }) {
  const { host } = new URL(useAddress())
  const push = [{ command: PUSH, ...(!dashboard && { note: `The first time it asks where your Aplat is: ${host}` }) }, ...(screens[0] ? [{ command: show(screens[0].id, dashboard?.id ?? NEW) }] : [])]
  const from = (dashboards.find(({ madeBy }) => madeBy === 'aplat') ?? dashboards[0])?.id
  return (
    <>
      <Steps items={[
        dashboard ? { title: 'Get it', content: <Terminal lines={[{ command: login(host), note: 'Once, to reach this Aplat' }, { command: get(dashboard.id) }, { command: install(dashboard.id) }]} /> } : { title: 'Start', content: <Terminal lines={[{ command: create(), note: `Without pnpm: npm create @elsmr/aplat@latest ${NEW}, and then npm run instead of pnpm` }, { command: install(NEW) }]} /> },
        { title: 'See it while you work', content: <Terminal lines={[{ command: DEV, note: 'Opens the emulator. Works without an Aplat, with Demo data' }]} /> },
        { title: 'Put it on a screen', content: <><Terminal lines={push} /><p className="text-xs text-muted-foreground">Or ask your agent. It can do this over MCP.</p></> },
      ]} />
      {!dashboard && from && <Hint icon="link" title="Start from one you have" body="Once you are logged in, you can use your own dashboards and your real data."><Terminal lines={[{ command: login(host) }, { command: create(from) }]} /></Hint>}
      <Hint icon="agent" title="Working with an agent?" body="These skills teach it to make good e-ink pages."><Terminal lines={[{ command: SKILLS }]} /></Hint>
    </>
  )
}

/** Where a new dashboard comes, until there is one. */
const Nothing = () => <div className="grid aspect-4/3 w-full place-items-center rounded-xl border-2 border-dashed border-input p-6 text-center text-muted-foreground">Your dashboard appears here</div>
function Picture({ what, screen, isInBrowser = false }: { what: string | null, screen: Kind, /** As the emulator on that computer. */ isInBrowser?: boolean }) {
  const picture = useDrawing(what, screen.panel)
  if (!what) return <Nothing />
  if (!isInBrowser) return <Drawn screen={drawingOf(screen)} picture={picture} alt="What it shows" within={['100cqw', '34rem']} />
  return (
    <div aria-hidden className="overflow-hidden rounded-xl border border-input">
      <div className="flex h-9 items-center gap-2 border-b bg-surface px-3.5 font-mono text-[0.8125rem] text-muted-foreground">{[0, 1, 2].map((one) => <span key={one} className="size-2.5 rounded-full bg-border" />)}<span className="ml-3">localhost:4190</span></div>
      <div className="@container p-6"><Drawn screen={drawingOf(screen)} picture={picture} alt="" within={['100cqw', '30rem']} className="mx-auto" /></div>
    </div>
  )
}

/** The steps, and beside them what comes of it. */
const Two = ({ steps, children }: { steps: ReactNode, children: ReactNode }) => (
  <div className="grid items-start gap-x-14 gap-y-8.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
    <div className="flex min-w-0 flex-col gap-6">{steps}</div>
    <div className="@container flex min-w-0 flex-col gap-4 lg:sticky lg:top-7">{children}</div>
  </div>
)
type Built = { dashboard?: Dashboard, screens: readonly Screen[] }

/** An agent makes or changes a dashboard in this Aplat. */
function Build({ dashboard, screens }: Built) {
  const [dashboards, job] = [useDashboards(), useJob(dashboard?.id)]
  const { screen } = useKind(screens)
  // Each step of an agent can be a new version.
  useEffect(() => { if (job) void dashboards.refetch() }, [job?.id, job?.steps.length, job?.isOver])
  const made = dashboard ?? dashboards.data?.find(({ id }) => id === job?.dashboard)
  return (
    <>
      <Two steps={<WithAgent dashboard={dashboard} job={job} screens={screens} />}>
        <Picture what={made ? `${made.version}.${made.id}` : null} screen={screen} />
        {!dashboard && made && <Button label={`Open ${made.name}`} intent="primary" href={`dashboards/${made.id}`} />}
      </Two>
      <p className="border-t pt-5 text-muted-foreground">Want to keep it in Git or share it? <a href={dashboard ? `dashboards/${dashboard.id}/computer` : 'dashboards/by/computer'} className="link">Make it on your computer</a></p>
    </>
  )
}
/** Someone makes or changes it in a folder, with their own tools. */
function Computer({ dashboard, screens }: Built) {
  const dashboards = useDashboards().data ?? []
  const { screen } = useKind(screens)
  return <Two steps={<OnComputer dashboard={dashboard} dashboards={dashboards} screens={screens} />}><Picture what={dashboard ? `${dashboard.version}.${dashboard.id}` : '_example.morning'} screen={screen} isInBrowser /></Two>
}

const Loading = () => <Two steps={<StepsLoading />}><Drawn screen={drawingOf(useScreens().data?.[0] ?? noScreen)} picture={undefined} alt="" within={['100cqw', '34rem']} /></Two>
/** For who begins with nothing: the commands have the names of what is there. */
function WithScreens({ like, children }: { like: ReactNode, children: (screens: readonly Screen[]) => ReactNode }) {
  return <State query={keptWith(useScreens(), useDashboards())} what="screens" like={like}>{children}</State>
}
export const CreatePage = () => <Page title="Create a dashboard" back={{ label: 'Dashboards', href: 'dashboards' }}><WithScreens like={<Two steps={<StepsLoading />}><Nothing /></Two>}>{(screens) => <Build screens={screens} />}</WithScreens></Page>
export const CreateOnComputerPage = () => <Page title="Create a dashboard on your computer" back={{ label: 'Create a dashboard', href: 'dashboards/by/you' }}><WithScreens like={<Loading />}>{(screens) => <Computer screens={screens} />}</WithScreens></Page>
export const BuildPage = () => <WithDashboard like={<Loading />}>{(dashboard, screens) => <Page title={`Build ${dashboard.name}`} back={{ label: dashboard.name, href: `dashboards/${dashboard.id}` }}><Build key={dashboard.id} dashboard={dashboard} screens={screens} /></Page>}</WithDashboard>
export const BuildOnComputerPage = () => <WithDashboard like={<Loading />}>{(dashboard, screens) => <Page title={`Build ${dashboard.name} on your computer`} back={{ label: `Build ${dashboard.name}`, href: `dashboards/${dashboard.id}/build` }}><Computer key={dashboard.id} dashboard={dashboard} screens={screens} /></Page>}</WithDashboard>
