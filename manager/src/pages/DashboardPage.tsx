import { useState } from 'react'
import { Alert, Button, DetailPage, List, Section, useParams } from 'etikit'
import { useDashboards, useGoBack, useScreens, useVersions } from '../api.ts'
import { Messages, Needs } from '../needs.tsx'
import { kept, Lost } from '../parts.tsx'
import { shownOn, statusOf, when } from '../words.ts'

const FEW = 10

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
              : <Needs dashboard={dashboard} />}
            {dashboard.messages.can.length > 0 && <Messages dashboard={dashboard} />}
            <Section title="Versions"><Versions id={dashboard.id} /></Section>
          </>
        ),
      })}
    />
  )
}
