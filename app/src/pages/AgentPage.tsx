import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Page, Section, Status } from 'aplat-design'
import { ask, useDashboards, useScreens, useWork } from '../api.ts'
import { Command } from '../parts/Command.tsx'
import { StepList } from '../parts/StepList.tsx'
import { when } from '../words.ts'
import type { Job } from '../words.ts'

const nameOf = ({ dashboard, said }: Job, dashboards: readonly { id: string, name: string }[]) => dashboards.find(({ id }) => id === dashboard)?.name ?? said ?? dashboard

type Device = { id: string, name: string, kind: 'browser' | 'agent', since: string }
/** Browsers and agents of other computers. Those on the computer of Aplat need nothing. */
function Devices() {
  const client = useQueryClient()
  const { data } = useQuery({ queryKey: ['devices'], queryFn: () => ask<Device[]>('devices'), networkMode: 'always' })
  if (!data?.length) return null
  const remove = (id: string) => ask(`devices/${id}`, {}, 'DELETE').finally(() => client.invalidateQueries({ queryKey: ['devices'] }))
  return (
    <Section title="Who may come in from other computers">
      <ul>{data.map(({ id, name, kind, since }) => <li key={id} className="flex items-center gap-4 border-b py-2.5"><div className="flex-1 leading-snug"><p className="font-medium">{name}</p><p className="text-[0.94em] text-muted-foreground">{kind === 'agent' ? 'An agent' : 'A browser'}, since {when(since)}</p></div><Button label="Remove" intent="quiet" confirm={kind === 'agent' ? 'Its key stops working at once.' : 'It has to type a new code to come in again.'} onClick={() => remove(id)} /></li>)}</ul>
    </Section>
  )
}

/** For people who have a coding agent already. It is told once where Aplat is. */
export function AgentPage() {
  const [work, screens, dashboards] = [useWork().data, useScreens().data, useDashboards().data]
  const client = useQueryClient()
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
      <Section title="Connect it once" body={needsKey ? 'It needs a key, because it comes from another computer. You see the key only now.' : undefined}>{needsKey && !key ? <Button label="Make a key" intent="primary" onClick={async () => { setKey((await ask<{ key: string }>('devices', { name: 'Coding agent' })).key); await client.invalidateQueries({ queryKey: ['devices'] }) }} className="self-start" /> : ways.map(([who, command]) => <div key={who} className="flex flex-col gap-2"><p>{who}</p><Command text={command} /></div>)}</Section>
      <Section title="Then ask it"><p>Make a dashboard with Aplat{screen ? ` for ${screen}` : ''} that is a quiet clock. Only when the washing is done or the bins have to go out, say so, big.</p></Section>
      <Devices />
    </Page>
  )
}
