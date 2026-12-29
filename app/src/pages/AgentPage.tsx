import { useState } from 'react'
import { Button, Page, Section, Status } from 'aplat-design'
import { ask, useDashboards, useScreens, useWork } from '../api.ts'
import { Command } from '../parts/Command.tsx'
import { StepList } from '../parts/StepList.tsx'
import type { Answers, Job } from '../words.ts'

const nameOf = ({ dashboard, said }: Job, dashboards: readonly { id: string, name: string }[]) => dashboards.find(({ id }) => id === dashboard)?.name ?? said ?? dashboard

/** For people who have a coding agent already. It is told once where Aplat is. */
export function AgentPage() {
  const [work, screens, dashboards] = [useWork().data, useScreens().data, useDashboards().data]
  const [key, setKey] = useState<string>()
  const address = `${location.origin}/mcp`
  /** Only who comes from another computer needs a key. */
  const needsKey = !['127.0.0.1', 'localhost'].includes(location.hostname)
  const header = key ? ` --header "Authorization: Bearer ${key}"` : ''
  const ways = [['Claude Code', `claude mcp add --transport http aplat ${address}${header}`], ['Any other agent with MCP', key ? `${address}\nAuthorization: Bearer ${key}` : address]]
  const job = work?.jobs.findLast(({ by }) => by)
  const name = job && nameOf(job, dashboards ?? [])
  const screen = screens?.[0]?.name
  return (
    <Page title="Your own coding agent" body="It sees your data and your screens, builds the dashboard, and looks at the result. You watch it here." className="gap-8 md:pt-4.5 [&>*]:max-w-3xl [&>header>p]:max-w-[46ch] [&>header>p]:text-foreground">
      <div className="flex flex-col items-start gap-3">
        <Status className="text-base text-foreground">{!work?.agent ? 'Waiting for your agent' : !job ? `${work.agent.name} is connected. Now ask it for something.` : `${job.by} ${job.isOver ? 'made' : 'is making'} ${name}`}</Status>
        {job && !job.isOver && <StepList steps={job.steps} />}
        {job?.dashboard && <Button label={job.isOver ? `Open ${name}` : 'Watch it work'} intent="primary" href={`/dashboards/${job.dashboard}`} />}
      </div>
      <Section title="Connect it once" body={needsKey ? 'It needs a key, because it comes from another computer. You see the key only now.' : undefined}>{needsKey && !key ? <Button label="Make a key" intent="primary" onClick={async () => setKey((await ask<Answers['POST devices']>('devices', { name: 'Coding agent' })).key)} className="self-start" /> : ways.map(([who, command]) => <div key={who} className="flex flex-col gap-2"><p>{who}</p><Command text={command} /></div>)}</Section>
      <Section title="Then ask it"><p>Make a dashboard with Aplat{screen ? ` for ${screen}` : ''} that is a quiet clock. Only when the washing is done or the bins have to go out, say so, big.</p></Section>
    </Page>
  )
}
