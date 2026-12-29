import { useState } from 'react'
import { Field, Form } from 'aplat-design'
import { useCatalog, useChange, useConnections, useOffers } from '../api.ts'
import { changedIn, choosableIn, extraIn, listOf } from '../words.ts'
import type { Dashboard, Takes } from '../words.ts'
import { Connect } from './Connect.tsx'
import { useAppNames } from './Examples.tsx'

/** What the home has for it, one choice for each, saved at once. */
function Choose({ dashboard: { id, needs } }: { dashboard: Dashboard }) {
  const change = useChange()
  const offers = useOffers(id, true).data
  if (!offers) return <p className="text-muted-foreground">Looking at what your home has</p>
  const rows = choosableIn(needs, offers)
  if (!rows.length) return <p className="text-muted-foreground">Nothing in your home fits yet.</p>
  const save = async (values: Record<string, string>) => {
    for (const { name, offer } of changedIn(rows, values)) await (offer ? change(`dashboards/${id}/need`, { need: name, ...offer }) : change(`dashboards/${id}/needs`, { [name]: null }))
  }
  return <Form autosave values={Object.fromEntries(rows.map(({ name, value }) => [name, value]))} onSubmit={save} className="gap-3">{rows.map(({ name, label, options }) => <Field key={name} name={name} label={label} type="select" options={options} />)}</Form>
}

/** What a page is whole without: apps, and things of the home. Closed at first, because nothing is missing, and the home is only asked when someone opens it. */
export function More({ takes, dashboard }: { takes: Takes, dashboard?: Dashboard }) {
  const [catalog, connections, nameOf] = [useCatalog().data ?? [], useConnections().data, useAppNames()]
  const [isOpen, open] = useState(false)
  if (!connections) return null
  const apps = catalog.filter(({ id }) => extraIn(takes, connections).includes(id))
  const hasNeeds = connections.length > 0 && dashboard?.needs.some(({ optional, many }) => optional && !many)
  if (!apps.length && !hasNeeds) return null
  return (
    <details className="mt-2 w-full" open={isOpen} onToggle={({ currentTarget }) => open(currentTarget.open)}>
      <summary className="cursor-pointer font-medium">It can show more{[hasNeeds && 'of your home', apps.length > 0 && `with ${listOf(apps.map(({ id }) => nameOf(id)))}`].filter(Boolean).map((one, i) => `${i ? ', and' : ''} ${one}`)}</summary>
      {isOpen && <div className="mt-2 flex flex-col gap-4"><div>{apps.map((app) => <Connect key={app.id} app={app} />)}</div>{hasNeeds && <Choose dashboard={dashboard!} />}</div>}
    </details>
  )
}
