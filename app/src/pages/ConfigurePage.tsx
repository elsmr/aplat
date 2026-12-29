import { useState } from 'react'
import { AppLogo, Button, Dropdown, Field, Form, List, Page, Row, Screen as Drawn, Section, State, Tag } from 'aplat-design'
import { useCatalog, useChange, useConnections, useDrawing, useOffers, useReleases, useVersions } from '../api.ts'
import { drawingOf } from '../hardware.ts'
import { useKind } from '../kinds.ts'
import { logoOf } from '../logos.ts'
import { Choices } from '../parts/Choices.tsx'
import { Connect } from '../parts/Connect.tsx'
import { useAppNames } from '../parts/Maker.tsx'
import { useUpdate } from '../parts/Update.tsx'
import { changedIn, changesOf, choosableIn, when } from '../words.ts'
import type { Answers, Dashboard, Screen } from '../words.ts'
import { WithDashboard } from './DashboardPage.tsx'

/** The apps that it can ask, each to connect right here. */
function Data({ dashboard: { uses } }: { dashboard: Dashboard }) {
  const [catalog, connections, nameOf] = [useCatalog().data ?? [], useConnections().data ?? [], useAppNames()]
  const apps = Object.keys(uses)
  if (!apps.length) return null
  return (
    <Section title="Data" actions={<a href="/data" className="link text-xs">All connections</a>} className="gap-3">
      <List>
        {apps.map((id) => {
          const [connection, app] = [connections.find((one) => one.id === id), catalog.find((one) => one.id === id)]
          if (!connection && app) return <li key={id}><Connect app={app} /></li>
          return (
            <Row key={id} before={<AppLogo src={logoOf(id)} />} title={nameOf(id)} note={connection ? undefined : 'Not in the catalog'}>
              {!connection ? <Button label="Connect" name={nameOf(id)} href="/data" className="self-center" /> : ['away', 'signed-out'].includes(connection.state) ? <Tag look="ink">Offline</Tag> : <Tag>Connected</Tag>}
            </Row>
          )
        })}
      </List>
    </Section>
  )
}

/** What the home has for each thing that it shows by a name of its own, and what it may do with that. */
function Things({ dashboard: { id, needs, messages } }: { dashboard: Dashboard }) {
  const change = useChange()
  const isAsked = needs.some(({ many }) => !many)
  const offers = useOffers(id, isAsked).data
  const rows = offers ? choosableIn(needs, offers) : []
  const save = async (values: Record<string, string>) => {
    for (const { name, offer } of changedIn(rows, values)) await (offer ? change(`dashboards/${id}/need`, { need: name, ...offer }) : change(`dashboards/${id}/needs`, { [name]: null }))
  }
  if (!rows.length && !messages.problem) return null
  return (
    <Section title="Your home" className="gap-2">
      {rows.length > 0 && <Form autosave rows values={Object.fromEntries(rows.map(({ name, value }) => [name, value]))} onSubmit={save} className="max-w-none">{rows.map(({ name, label, may, options }) => <Field key={name} name={name} label={label} hint={may ?? undefined} type="select" options={options} />)}</Form>}
      {messages.problem && <List><Row title="Messages of its screen" note="It wants to show them"><Button label="Allow" onClick={() => change(`dashboards/${id}/messages`, { can: messages.can })} className="self-center" /></Row></List>}
    </Section>
  )
}

/** Those of its repository. */
function Releases({ dashboard }: { dashboard: Dashboard }) {
  const releases = useReleases(dashboard)
  const { update, sure } = useUpdate(dashboard)
  const nameOf = ({ version, commit }: Answers['GET dashboards/id/releases']['all'][number], i: number) => `${version ?? commit.slice(0, 7)}${i === 0 ? ', newest' : ''}`
  return (
    <Section title="Version">
      <State query={releases} what="versions" lines={1}>
        {({ now, all }) => (
          <div className="flex flex-wrap items-center gap-3">
            <Dropdown label="Version" value={now ?? ''} options={[...(all.some(({ commit }) => commit === now) || !now ? [] : [{ value: now, label: dashboard.release ?? now.slice(0, 7) }]), ...all.map((one, i) => ({ value: one.commit, label: nameOf(one, i) }))]} onChange={(to) => { if (to !== now) void update(to) }} />
            {sure}
          </div>
        )}
      </State>
    </Section>
  )
}

const FEW = 5
/** All that changed here, by whom, and the way back. */
function Changes({ dashboard: { id } }: { dashboard: Dashboard }) {
  const change = useChange()
  const versions = useVersions(id)
  const [isAll, showAll] = useState(false)
  return (
    <Section title="Your changes" className="gap-3">
      <State query={versions} what="versions">
        {(all) => {
          const changes = changesOf(all)
          return (
            <>
              <List>{(isAll ? changes : changes.slice(0, FEW)).map(({ version, said, at, by }, i) => (
                <Row key={version} title={said} note={[when(at), by?.replace(/^claude-code$/, 'Claude Code')].filter(Boolean).join(', ')}>
                  {i === 0 ? <Tag>Now</Tag> : <Button label="Go back" icon="undo" name={said} intent="quiet" onClick={() => change(`dashboards/${id}/back`, { version: all[0].version, to: version })} className="self-center" />}
                </Row>
              ))}</List>
              {!isAll && changes.length > FEW && <Button label="Show all" intent="quiet" onClick={() => showAll(true)} className="-ml-2.5" />}
            </>
          )
        }}
      </State>
    </Section>
  )
}

function Configure({ dashboard, screens }: { dashboard: Dashboard, screens: readonly Screen[] }) {
  const { id, name, version, problem, from, choices } = dashboard
  const { screen } = useKind(screens)
  const picture = useDrawing(problem ? null : `${version}.${id}`, screen.panel)
  return (
    <Page title={`Configure ${name}`} back={{ label: name, href: `/dashboards/${id}` }}>
      <div className="grid items-start gap-x-14 gap-y-8.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className="flex min-w-0 flex-col gap-8.5 max-lg:order-2">
          {version && Object.keys(choices).length > 0 && <Choices dashboard={id} version={version} />}
          <Data dashboard={dashboard} />
          <Things dashboard={dashboard} />
          {from && <Releases dashboard={dashboard} />}
          <Changes dashboard={dashboard} />
        </div>
        <div className="@container lg:sticky lg:top-7"><Drawn screen={drawingOf(screen)} picture={picture} alt="What it shows" moves={`dashboard-${id}`} within={['100cqw', '80svh']} /></div>
      </div>
    </Page>
  )
}
/** What can be chosen for one dashboard. It counts on every screen that shows it. */
export const ConfigurePage = () => <WithDashboard>{(dashboard, screens) => <Configure key={dashboard.id} dashboard={dashboard} screens={screens} />}</WithDashboard>
