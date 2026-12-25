import { useState } from 'react'
import { Alert, Button, DetailPage, List, ready, Section, useParams } from 'etikit'
import { useDashboards, useGoBack, useScreens, useVersions } from '../api.ts'
import { kept, Lost } from '../parts.tsx'
import { capital, kindOf, nameOf, shownOn, statusOf, when } from '../words.ts'
import type { Need } from '../words.ts'

const FEW = 10

const Names = ({ needs }: { needs: readonly Need[] }) => (
  <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-8 gap-y-1 text-base">
    {needs.map((need) => <li key={need.name}>{nameOf(need)} <span className="text-muted-foreground">{kindOf(need)}</span></li>)}
  </ul>
)

function Needs({ needs }: { needs: readonly Need[] }) {
  const missing = needs.filter(({ problem }) => problem)
  const [connected, spare] = [true, false].map((is) => needs.filter(({ problem, thing }) => !problem && !!thing === is))
  if (!needs.length) return <p className="text-base text-muted-foreground">Nothing. It works by itself.</p>
  return (
    <>
      {missing.length > 0 && (
        <Section title="Not connected yet" body="For now this is done in the settings of the server.">
          <List label="what is not connected" query={ready(missing.map((need) => ({ ...need, id: need.name })))} empty={{ title: '' }} item={(need) => ({
            title: nameOf(need),
            body: need.thing ? need.problem! : capital(kindOf(need)),
          })} />
        </Section>
      )}
      {connected.length > 0 && <Section title="Connected"><Names needs={connected} /></Section>}
      {spare.length > 0 && (
        <details className="text-base">
          <summary className="w-fit cursor-pointer rounded-md">{spare.length} more could be connected, but it works without</summary>
          <div className="pt-4"><Names needs={spare} /></div>
        </details>
      )}
    </>
  )
}

function Versions({ id }: { id: string }) {
  const [most, setMost] = useState(FEW)
  const versions = useVersions(id)
  const goBack = useGoBack(id)
  const newest = versions.data?.[0]?.version
  const query = kept(versions)
  return (
    <>
      <List label="versions" query={{ ...query, data: query.data?.slice(0, most).map((one) => ({ ...one, id: one.version })) }} empty={{ title: 'No versions yet', body: 'Every save keeps the version before it.' }} item={({ version, at, text }) => ({
        title: when(at),
        body: text,
        ...(version === newest ? { status: { label: 'Now', tone: 'success' } } : { actions: [{ label: 'Go back to this one', done: `Back to the version of ${when(at)}`, onClick: () => goBack(newest!, version) }] }),
      })} />
      {(query.data?.length ?? 0) > most && <Button label="Show older versions" onClick={() => setMost(most + 50)} />}
    </>
  )
}

export function DashboardPage() {
  const { id } = useParams<{ id: string }>()
  const [screens, dashboards] = [useScreens(), useDashboards()]
  const dashboard = dashboards.data?.find((one) => one.id === id)
  const query = { ...kept(dashboards), data: dashboard, ...(dashboards.data && !dashboard && { error: new Error('There is no such dashboard.') }) }
  return (
    <DetailPage
      query={query}
      what="dashboard"
      back={{ label: 'Dashboards', href: '/dashboards' }}
      view={(dashboard) => ({
        title: dashboard.name,
        status: statusOf(dashboard),
        body: screens.data && shownOn(dashboard.id, screens.data),
        children: (
          <>
            <Lost queries={[screens, dashboards]} />
            {dashboard.problem
              ? <Alert tone="danger" title="No screen can show this now" body={`${dashboard.problem} Go back to an older version below.`} />
              : <Section title="What it needs"><Needs needs={dashboard.needs} /></Section>}
            <Section title="Versions"><Versions id={dashboard.id} /></Section>
          </>
        ),
      })}
    />
  )
}
