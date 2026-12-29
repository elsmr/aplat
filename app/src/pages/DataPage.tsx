import { useState } from 'react'
import { AppLogo, Alert, Button, List, Page, Popover, State, Tag } from 'aplat-design'
import { useCatalog, useChange, useConnections, useDashboards } from '../api.ts'
import { logoOf } from '../logos.ts'
import { Needs } from '../parts/Connect.tsx'
import type { Wanted } from '../parts/Connect.tsx'
import { Help } from '../parts/Help.tsx'
import { kept, Lost } from '../parts/Lost.tsx'
import { appOf, hostOf, listOf, stateOfConnection } from '../words.ts'
import type { App, Connection, Dashboard } from '../words.ts'

/** One connection: whether it works, who uses it, and what can be done with it. */
function One({ connection, app, dashboards }: { connection: Connection, app: App | undefined, dashboards: readonly Dashboard[] }) {
  const change = useChange()
  const [isAsked, ask] = useState(false)
  const { name, id, title, state, fields, usedBy } = connection
  const [isBroken, isOut] = [['away', 'signed-out'].includes(state), state === 'signed-out']
  const calendars = Array.isArray(fields.calendars) ? fields.calendars as string[] : []
  const users = usedBy.map((user) => ({ id: user, name: dashboards.find((one) => one.id === user)?.name ?? user }))
  /** What it was connected with is asked again, for this one and not for another of the same app. */
  const wanted: Wanted | null = isOut ? { id, name: title, connect: 'sign-in', address: '', key: null } : app ? { ...app, id } : null
  const loss = `${users.length ? `${listOf(users.map((one) => one.name))} ${users.length === 1 ? 'gets' : 'get'} nothing from it then.` : 'No dashboard uses it.'} Its key is deleted here.`
  return (
    <li className="border-b py-3" style={{ viewTransitionName: `app-${id}` }}>
      <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">
        <AppLogo src={logoOf(app?.id ?? id)} />
        <div className="min-w-40 flex-1 leading-snug">
          <p className="font-medium wrap-anywhere">{title}</p>
          <p className="text-xs text-muted-foreground">
            {[stateOfConnection(connection) ?? (calendars.length ? listOf(calendars) : hostOf(fields.url)), users.length ? 'Used by ' : 'Not used yet'].filter(Boolean).join('. ')}
            {users.length > 0 && <>{users.map((one, i) => <span key={one.id}>{i > 0 && ', '}<a href={`dashboards/${one.id}/configure`} className="link">{one.name}</a></span>)}</>}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Tag look={isBroken ? 'ink' : 'plain'}>{isOut ? 'Signed out' : isBroken ? 'Offline' : state === 'starting' ? 'Starting' : 'Connected'}</Tag>
          {isBroken && !isAsked && <Button label={isOut ? 'Sign in again' : 'Reconnect'} name={title} onClick={() => ask(true)} className="self-center" />}
          <Popover label={`More about ${title}`} icon="more" iconOnly intent="quiet" items={[
            ...(calendars.length ? [{ label: 'Add a calendar', icon: 'add', onClick: () => ask(true) } as const] : wanted ? [{ label: 'Change address or key', icon: 'configure', onClick: () => ask(true) } as const] : []),
            { label: 'Disconnect', icon: 'delete', confirm: loss, done: `${title} is disconnected`, onClick: () => change(`connections/${name}`, {}, 'DELETE') },
          ]} />
        </div>
      </div>
      {isAsked && (
        <div className="flex flex-col items-start gap-1 pt-3 pb-1 pl-11.5 max-sm:pl-0 [&>form]:w-full">
          {wanted ? <Needs app={wanted} address={typeof fields.url === 'string' ? fields.url : undefined} onDone={() => ask(false)} /> : <Alert title="Disconnect it and connect its address again" />}
          <Button label="Not now" intent="quiet" onClick={() => ask(false)} />
        </div>
      )}
    </li>
  )
}

/** Where dashboards get their data. */
export function DataPage() {
  const [catalog, connections, dashboards] = [useCatalog().data ?? [], useConnections(), useDashboards()]
  return (
    <Page title="Data" actions={<Button label="Connect" icon="add" intent="primary" href="data/connect" />}>
      <Lost queries={[connections]} />
      {/* With the names of the dashboards, because Disconnect says who loses what. */}
      <State query={{ ...kept(connections), data: dashboards.isPending ? undefined : connections.data }} what="apps" empty={{ title: 'Nothing is connected yet', body: 'Time, date and your own pictures work without anything.' }}>
        {(all) => <List label="Connected" className="max-w-215">{all.map((one) => <One key={one.name} connection={one} app={appOf(one, catalog)} dashboards={dashboards.data ?? []} />)}</List>}
      </State>
      {connections.data?.some(({ state }) => state === 'away') && <Help />}
      <p className="max-w-215 text-xs text-muted-foreground">Speaking instead of typing works with <a href="https://huggingface.co/moondream/parakeet-ultra" target="_blank" rel="noreferrer" className="link">Parakeet Ultra</a> by Moondream and NVIDIA, in the form that Olicorne gave it, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer" className="link">CC BY 4.0</a>.</p>
    </Page>
  )
}
