import { randomUUID } from 'node:crypto'
import type { ToolName } from '@elsmr/aplat-api'
import type { Tool } from '../mcp/mcp.ts'

type Input = Parameters<Tool['run']>[0]

/** One thing that an agent makes. The last of the `steps` is what it does now, and `dashboard` is null until it writes one. */
export type Job = { id: string, said: string | null, dashboard: string | null, by: string, steps: readonly string[], startedAt: number, lastAt: number, isOver: boolean }

/** An agent thinks between two steps, and not every one says that it is done. */
const THINKS = 2 * 60_000
const MOST_JOBS = 10
/** The tools with which an agent says that it is done. */
const ENDS: readonly ToolName[] = ['screen_show', 'dashboard_done']

const isWorking = ({ isOver, lastAt }: Job, now: number) => !isOver && now - lastAt < THINKS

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

/** The job that a step belongs to: that of its dashboard, else the one that this agent is at. */
const jobFor = (jobs: readonly Job[], dashboard: string | undefined, by: string, now: number): Job | null => {
  const open = jobs.filter((job) => isWorking(job, now)).toReversed()
  const mine = open.filter((job) => job.by === by)
  if (dashboard === undefined) return mine[0] ?? null
  return open.find((job) => job.dashboard === dashboard) ?? mine.find((job) => job.dashboard === null) ?? null
}

type Parts = { nameOf: Parameters<typeof stepFor>[2], now?: () => number }
/** What agents make, in memory, for whoever has the app open. */
export const openWork = ({ nameOf, now = Date.now }: Parts) => {
  let jobs: readonly Job[] = []
  let agent: { name: string, at: number } | null = null
  const change = (id: string, next: (job: Job) => Partial<Job>) => { jobs = jobs.map((job) => (job.id === id ? { ...job, ...next(job) } : job)) }
  const step = (id: string, text: string | null) => change(id, ({ steps }) => ({ lastAt: now(), steps: text === null || steps.at(-1) === text ? steps : [...steps, text] }))

  const heard = (tool: ToolName, input: Input, by: string) => {
    const text = stepFor(tool, input, nameOf)
    const known = jobFor(jobs, input.dashboard, by, now())
    if (!known && !['start', 'dashboard_write'].includes(tool)) return null
    const id = known?.id ?? randomUUID()
    if (!known) jobs = [...jobs, { id, said: null, dashboard: null, by, steps: [], startedAt: now(), lastAt: now(), isOver: false }].slice(-MOST_JOBS)
    change(id, (job) => ({ by, dashboard: job.dashboard ?? (tool === 'dashboard_write' ? input.dashboard : null), said: job.said ?? input.asked ?? null }))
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
        return { output, content }
      },
    })),
    state: () => ({ agent, jobs: jobs.map((job) => ({ ...job, isOver: !isWorking(job, now()) })) }),
  }
}
