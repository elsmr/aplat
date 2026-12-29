import { randomUUID } from 'node:crypto'
import type { ToolName } from '../commands.ts'
import type { Tool } from '../mcp/mcp.ts'

type Input = Parameters<Tool['run']>[0]

/** What someone asked for in the app. `dashboard` is null for a new one, `screen` is where it should go. */
export type Asked = { id: string, said: string, dashboard: string | null, screen: string | null }
/**
 * Who makes what someone asks for. `start` gives the words with which the person has to hand it over, or null when it starts by
 * itself. Then it says with `step` what it does and with `done` when it is ready.
 */
export type Maker = { start: (asked: Asked, hear: { step: (text: string) => void, done: () => void }) => string | null, stop: (id: string) => void }

/**
 * One thing that is being made. `said` is null while an agent works that nobody asked here. The last of the `steps` is what it does now.
 * `isShown` when a screen shows it already.
 */
export type Job = Omit<Asked, 'said'> & { said: string | null, handOver: string | null, by: string | null, steps: readonly string[], startedAt: number, lastAt: number, isOver: boolean }

/** An agent thinks between two steps, and not every one says that it is done. */
const THINKS = 2 * 60_000
/** A request that nobody took. */
const WAITS = 60 * 60_000
const MOST_JOBS = 10
/** The tools with which an agent says that it is done. */
const ENDS: readonly ToolName[] = ['screen_show', 'dashboard_done']
const LONGEST = 2000

/** The person has an agent already, so it only needs the words. */
export const ownAgent: Maker = {
  start: ({ said, dashboard, screen }) => [
    dashboard ? `In Aplat, change the dashboard "${dashboard}": ${said}` : `Make a dashboard with Aplat: ${said}`,
    ...(screen ? [`It is for the screen "${screen}".`] : []),
  ].join('\n'),
  stop: () => {},
}

export const isWorking = ({ isOver, lastAt, by }: Job, now: number) => !isOver && now - lastAt < (by ? THINKS : WAITS)

/** What an agent does, in the words of the person. Null for what is not worth a word. */
export const stepFor = (tool: ToolName, input: Input, nameOf: { screen: (id: string) => string, app: (id: string) => string }): string | null => {
  const size = input.screen ? `on ${nameOf.screen(input.screen)}` : input.width ? `in ${input.width} by ${input.height}` : ''
  const steps: Partial<Record<ToolName, string>> = {
    start: 'Reading how Aplat works', kit: input.example ? `Reading the example ${input.example}` : 'Reading the examples', screen_list: 'Looking at your screens',
    connection_list: input.connection ? `Looking at ${nameOf.app(input.connection)}` : 'Looking at your data', connection_try: `Asking ${nameOf.app(input.connection)}`,
    dashboard_get: `Reading ${input.dashboard}`, dashboard_write: input.version ? 'Changing the page' : 'Writing the page', dashboard_go_back: 'Going back to an older version',
    dashboard_look: `Looking at it${size && ` ${size}`}`, screen_show: `Putting it ${size}`,
  }
  return steps[tool] ?? null
}

/** The job that a step belongs to: that of its dashboard, else the one that someone waits for, else the one that this agent is at. */
export const jobFor = (jobs: readonly Job[], dashboard: string | undefined, by: string | null, now: number): Job | null => {
  const open = jobs.filter((job) => isWorking(job, now)).toReversed()
  const mine = open.filter((job) => job.by === null || job.by === by)
  if (dashboard === undefined) return mine[0] ?? null
  return open.find((job) => job.dashboard === dashboard) ?? mine.find((job) => job.dashboard === null) ?? null
}

type Parts = { maker: Maker, nameOf: Parameters<typeof stepFor>[2], now?: () => number }
/** What is being made, in memory: what someone asked in the app, and what agents do. */
export const openWork = ({ maker, nameOf, now = Date.now }: Parts) => {
  let jobs: readonly Job[] = []
  let agent: { name: string, at: number } | null = null
  const change = (id: string, next: (job: Job) => Partial<Job>) => { jobs = jobs.map((job) => (job.id === id ? { ...job, ...next(job) } : job)) }
  const add = (job: Job) => { jobs = [...jobs, job].slice(-MOST_JOBS) }
  const step = (id: string, text: string | null) => change(id, ({ steps }) => ({ lastAt: now(), steps: text === null || steps.at(-1) === text ? steps : [...steps, text] }))
  const fresh = (asked: Omit<Job, 'handOver' | 'by' | 'steps' | 'startedAt' | 'lastAt' | 'isOver'>): Job => ({ ...asked, handOver: null, by: null, steps: [], startedAt: now(), lastAt: now(), isOver: false })

  const heard = (tool: ToolName, input: Input, by: string | null) => {
    const text = stepFor(tool, input, nameOf)
    const known = jobFor(jobs, input.dashboard, by, now())
    if (!known && !['start', 'dashboard_write'].includes(tool)) return null
    const id = known?.id ?? randomUUID()
    if (!known) add(fresh({ id, said: null, dashboard: null, screen: null }))
    change(id, (job) => ({ by, isOver: false, dashboard: job.dashboard ?? (tool === 'dashboard_write' ? input.dashboard : null), said: job.said ?? input.asked ?? null }))
    step(id, text)
    return id
  }

  return {
    /** An agent that says hello. */
    meet: (name: string | null) => { agent = { name: name ?? 'Your agent', at: now() } },
    /** The same tools, seen by whoever has the app open. */
    watched: (tools: readonly Tool[]): readonly Tool[] => tools.map((tool) => ({
      ...tool,
      run: async (input, client) => {
        const id = heard(tool.name, input, client ?? 'Your agent')
        const { output, content } = await tool.run(input, client)
        if (id) step(id, null)
        if (id && ENDS.includes(tool.name)) change(id, () => ({ isOver: true }))
        const waiting = tool.name === 'start' ? jobs.filter((job) => job.said && job.steps.length < 2 && isWorking(job, now())) : []
        return { output, content: [...content, ...waiting.map(({ said, dashboard, screen }) => ({ type: 'text' as const, text: `The person waits in the app for this: ${JSON.stringify({ asked: said, dashboard: dashboard ?? 'a new one', screen })}` }))] }
      },
    })),
    state: () => ({ agent, jobs: jobs.map((job) => ({ ...job, isOver: !isWorking(job, now()) })) }),
    ask: ({ said, dashboard = null, screen = null }: Record<string, unknown>): Job => {
      if (typeof said !== 'string' || !said.trim() || said.length > LONGEST) throw new Error(`Say in at most ${LONGEST} letters what it should show.`)
      const asked: Asked = { id: randomUUID(), said: said.trim(), dashboard: dashboard as string | null, screen: screen as string | null }
      jobs = jobs.map((job) => (job.by === null && job.dashboard === asked.dashboard ? { ...job, isOver: true } : job))
      add(fresh(asked))
      const handOver = maker.start(asked, { step: (text) => step(asked.id, text), done: () => change(asked.id, () => ({ isOver: true })) })
      change(asked.id, () => ({ handOver }))
      return jobs.at(-1)!
    },
    stop: (id: string) => {
      maker.stop(id)
      change(id, () => ({ isOver: true }))
    },
  }
}
