import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Icon, Page, Screen as Drawn, Steps } from 'aplat-design'
import type { IconName } from 'aplat-design'
import { cn } from 'cn'
import { ask, useAddress, useDashboards, useDrawing, useScreens, useWork } from '../api.ts'
import { DEV, NEW, PUBLISH, SKILLS, create, get, login, show } from '../commands.ts'
import { drawingOf } from '../hardware.ts'
import { useKind } from '../kinds.ts'
import type { Kind } from '../kinds.ts'
import { Inline, Terminal, Words } from '../parts/Command.tsx'
import type { Answers, Dashboard, Job, Screen } from '../words.ts'
import { WithDashboard } from './DashboardPage.tsx'

/** Only who comes from another computer needs a key. */
const needsKey = !['127.0.0.1', 'localhost'].includes(location.hostname)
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
  /** Seen only on this page. A browser copies only right after a press, so the key has to be there before that. */
  const [key, setKey] = useState<string>()
  const last = isFor(dashboard, idea)
  const header = `Authorization: Bearer ${key ?? '…'}`
  const isWhole = !needsKey || key !== undefined
  const prompt = [`Connect to my Aplat over MCP: ${address}`, ...(needsKey ? [`With this header: ${header}`] : []), `Install its skills with: ${SKILLS}`, last].join('\n')
  return (
    <>
      <Steps items={[
        { title: 'Give this to your agent', content: (
          <>
            <Words name="for your agent" text={isWhole ? prompt : null}>Connect to my Aplat over MCP: <b>{address}</b>{needsKey && <>{'\n'}With this header: <b>{header}</b></>}{'\n'}Install its skills with: <Inline command={SKILLS} />{'\n'}{last}</Words>
            {!isWhole && <Button label="Make a key for it" intent="primary" onClick={async () => setKey((await ask<Answers['POST devices']>('devices', { name: 'Coding agent' })).key)} />}
            {!dashboard && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground">Ideas</span>{IDEAS.map(([name, words]) => <button key={name} type="button" aria-pressed={idea === words} onClick={() => choose(idea === words ? '' : words)} className="h-8 rounded-full border border-input px-3.25 text-[0.875rem] font-medium hover:bg-(--kit-selected) aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">{name}</button>)}</div>}
          </>
        ) },
        { title: 'Watch it here', content: <Watch job={job} /> },
        { title: 'Ask it to put it on a screen', content: screens.length ? <p className="text-xs text-muted-foreground">“Show it on {screens[0].name}.”</p> : <Button label="Add a screen" icon="add" href="screens/add" /> },
      ]} />
      <details className="border-t pt-4"><summary className="cursor-pointer font-medium">Set it up by hand</summary>
        <div className="flex flex-col gap-4 pt-3.5 text-xs">
          <div className="flex flex-col gap-1.5">Address for MCP<Words name="the address" text={address}><b>{address}</b></Words></div>
          {needsKey && <div className="flex flex-col gap-1.5">Its key, as a header<Words name="the key" text={isWhole ? header : null}><b>{header}</b></Words></div>}
          <div className="flex flex-col gap-1.5">Skills for good e-ink pages<Terminal lines={[{ command: SKILLS }]} /></div>
        </div>
      </details>
    </>
  )
}

const Hint = ({ icon, title, body, children }: { icon: IconName, title: string, body: string, children: ReactNode }) => (
  <div className="flex gap-4 border-t pt-5"><span className="grid w-7.5 shrink-0 justify-center pt-0.75"><Icon name={icon} /></span><div className="flex min-w-0 flex-1 flex-col gap-2.5"><div><h3 className="font-medium">{title}</h3><p className="text-xs text-muted-foreground">{body}</p></div>{children}</div></div>
)
function OnComputer({ dashboard, dashboards, screens }: { dashboard?: Dashboard, dashboards: readonly Dashboard[], screens: readonly Screen[] }) {
  const signIn = { command: login(new URL(useAddress()).host), note: 'Once, to reach this Aplat' }
  const publish = [{ command: PUBLISH }, ...(screens[0] ? [{ command: show(screens[0].id, dashboard?.id ?? NEW) }] : [])]
  const from = (dashboards.find(({ madeBy }) => madeBy === 'aplat') ?? dashboards[0])?.id
  return (
    <>
      <Steps items={[
        dashboard ? { title: 'Get it', content: <Terminal lines={[signIn, { command: get(dashboard.id) }, { command: `cd ${dashboard.id}` }]} /> } : { title: 'Start', content: <Terminal lines={[{ command: create() }, { command: `cd ${NEW}` }]} /> },
        { title: 'See it while you work', content: <Terminal lines={[{ command: DEV, note: 'Opens the emulator. Works without an Aplat, with Demo data' }]} /> },
        { title: 'Put it on a screen', content: <><Terminal lines={dashboard ? publish : [signIn, ...publish]} /><p className="text-xs text-muted-foreground">Or ask your agent. It can do this over MCP.</p></> },
      ]} />
      {!dashboard && from && <Hint icon="link" title="Start from one you have" body="Once you are logged in, you can use your own dashboards and your real data."><Terminal lines={[{ command: create(from), note: 'After aplat login' }]} /></Hint>}
      <Hint icon="agent" title="Working with an agent?" body="These skills teach it to make good e-ink pages."><Terminal lines={[{ command: SKILLS }]} /></Hint>
    </>
  )
}

/** Where a new dashboard comes, until there is one. */
const Nothing = () => <div className="grid aspect-4/3 w-full place-items-center rounded-xl border-2 border-dashed border-input p-6 text-center text-muted-foreground">Your dashboard appears here</div>
function Picture({ what, screen, isInBrowser }: { what: string | null, screen: Kind, isInBrowser: boolean }) {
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

const WAYS = [['agent', 'Ask your agent'], ['terminal', 'On your computer']] as const
/** The two ways to make or change a dashboard: an agent does it in this Aplat, or someone works in a folder. */
function Build({ dashboard, screens }: { dashboard?: Dashboard, screens: readonly Screen[] }) {
  const [way, choose] = useState<(typeof WAYS)[number][0]>('agent')
  const [dashboards, job] = [useDashboards(), useJob(dashboard?.id)]
  const { screen } = useKind(screens)
  // Each step of an agent can be a new version.
  useEffect(() => { if (job) void dashboards.refetch() }, [job?.id, job?.steps.length, job?.isOver])
  const made = dashboard ?? dashboards.data?.find(({ id }) => id === job?.dashboard)
  const bodies = { agent: dashboard ? 'Say what should change. It happens here, in this Aplat.' : 'Say what you want. It appears here, in this Aplat.', terminal: 'In a folder, with your own tools. Every save shows at once.' }
  const what = way === 'terminal' && !dashboard ? '_example.morning' : made ? `${made.version}.${made.id}` : null
  return (
    <>
      <div role="radiogroup" aria-label="How" className="grid gap-4 md:grid-cols-2">
        {WAYS.map(([id, name]) => (
          <label key={id} className="group relative flex cursor-pointer items-center gap-4 rounded-xl border border-input px-5 py-4.5 outline-offset-2 has-checked:border-foreground has-checked:bg-surface has-checked:ring-1 has-checked:ring-foreground has-focus-visible:outline-2">
            <input type="radio" name="way" checked={way === id} onChange={() => choose(id)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
            <span className="grid size-11.5 shrink-0 place-items-center rounded-xl bg-subtle group-has-checked:bg-primary group-has-checked:text-primary-foreground"><Icon name={id} className="size-5.5" /></span>
            <span className="leading-snug"><span className="block font-medium">{name}</span><span className="block text-xs text-muted-foreground">{bodies[id]}</span></span>
          </label>
        ))}
      </div>
      <div className="mt-3.5 grid items-start gap-x-14 gap-y-8.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div className="flex min-w-0 flex-col gap-6">{way === 'agent' ? <WithAgent dashboard={dashboard} job={job} screens={screens} /> : <OnComputer dashboard={dashboard} dashboards={dashboards.data ?? []} screens={screens} />}</div>
        <div className="@container flex min-w-0 flex-col gap-4 lg:sticky lg:top-7">
          <Picture what={what} screen={screen} isInBrowser={way === 'terminal'} />
          {way === 'agent' && !dashboard && made && <Button label={`Open ${made.name}`} intent="primary" href={`dashboards/${made.id}`} />}
        </div>
      </div>
    </>
  )
}

export function CreatePage() {
  const screens = useScreens().data ?? []
  return <Page title="Create a dashboard" back={{ label: 'Dashboards', href: 'dashboards' }}><Build screens={screens} /></Page>
}
export const BuildPage = () => <WithDashboard>{(dashboard, screens) => <Page title={`Build ${dashboard.name}`} back={{ label: dashboard.name, href: `dashboards/${dashboard.id}` }}><Build key={dashboard.id} dashboard={dashboard} screens={screens} /></Page>}</WithDashboard>
