import { Alert, Button, DataTable, DetailPage, Field, Form, navigate, ready, Section, useParams } from 'etikit'
import { ask, useConnections, useDashboards, useHomeChange, useOffers, useThings } from '../api.ts'
import { kept, Lost, SourceForm } from '../parts.tsx'
import { byKind, capital, lossOf, manyOf, nameOf, namesFor, rightOf, rightsOf, stateOf, titleOf, toName, wordFor } from '../words.ts'
import type { Offer, Thing } from '../words.ts'

const MANY = 10

const Rights = ({ title, of, possible }: { title: string, of: string, possible: readonly string[] }) => (
  <fieldset className="flex flex-col gap-2">
    <legend className="mb-2 text-sm font-medium">{title}</legend>
    {possible.map((right) => <Field key={right} type="checkbox" optional name={`${of}-${right}`} label={capital(rightOf(right))} />)}
  </fieldset>
)
const chosenOf = (values: Record<string, unknown>, of: string, possible: readonly string[]) => possible.filter((right) => values[`${of}-${right}`])

/** Their names, and what screens may do with those of one kind. */
function Choose({ from, offers, taken }: { from: string, offers: readonly Offer[], taken: readonly string[] }) {
  const change = useHomeChange()
  const names = namesFor(offers, taken)
  const isTwice = (label: string) => offers.filter((one) => one.label === label).length > 1
  const nameIn = (values: Record<string, unknown>, { id }: Offer) => toName(String(values[id] ?? ''))
  const check = (values: Record<string, unknown>) => {
    const all = offers.map((one) => nameIn(values, one))
    return Object.fromEntries(offers.map(({ id }, i) => [id, !all[i] ? 'Use letters or digits.' : taken.includes(all[i]) || all.indexOf(all[i]) !== i ? 'Something else has this name.' : undefined]))
  }
  /** One by one, so that what is done stays done when one fails. */
  const save = async (values: Record<string, unknown>) => {
    for (const one of offers) await ask(`things/${nameIn(values, one)}`, { from, id: one.id, can: chosenOf(values, one.kind, one.possible) })
  }
  return (
    <Form submit={offers.length === 1 ? 'Add it' : `Add ${offers.length} things`} done="Your dashboards can use it now" values={Object.fromEntries(offers.map(({ id }, i) => [id, nameOf({ name: names[i] })]))} check={check} onSubmit={(values: Record<string, unknown>) => change(() => save(values))}>
      <p className="text-base text-muted-foreground">Give {offers.length === 1 ? 'it a short name' : 'each a short name'}. A dashboard that asks for the same name gets it as a proposal.</p>
      {offers.map(({ id, label }) => <Field key={id} name={id} label={label} hint={isTwice(label) ? id : undefined} maxLength={30} />)}
      {byKind(offers).filter(([, [{ possible }]]) => possible.length).map(([kind, [{ possible, label }, ...more]]) => (
        <Rights key={kind} title={`What may screens do with ${more.length ? `these ${manyOf(kind)}` : label}?`} of={kind} possible={possible} />
      ))}
    </Form>
  )
}

function Change({ thing: { name, can, possible } }: { thing: Thing }) {
  const change = useHomeChange()
  return (
    <Form submit="Save" done={`${nameOf({ name })} saved`} values={Object.fromEntries(can.map((right) => [`may-${right}`, true]))} onSubmit={(values: Record<string, unknown>) => change(() => ask(`things/${name}`, { can: chosenOf(values, 'may', possible) }))}>
      <Rights title={`What may screens do with ${nameOf({ name })}?`} of="may" possible={possible} />
    </Form>
  )
}

function Chosen({ things, dashboardsOf }: { things: readonly Thing[], dashboardsOf: (ids: readonly string[]) => string[] }) {
  const change = useHomeChange()
  const rows = things.map((thing) => ({
    thing, id: thing.name, name: nameOf(thing), label: nameOf(thing) === thing.label || thing.name === thing.label ? null : thing.label,
    kind: capital(wordFor(thing.kind)), may: thing.can.length ? capital(rightsOf(thing.can)) : 'Only show it', used: dashboardsOf(thing.usedBy).join(', '),
  }))
  return (
    <DataTable
      label="things" query={ready(rows)} empty={{ title: '' }} search={rows.length > MANY ? ['name', 'label'] : []}
      columns={[{ key: 'name', header: 'Name', detail: 'label' }, { key: 'kind', header: 'Kind' }, { key: 'may', header: 'Screens may' }, { key: 'used', header: 'Used by', empty: 'No dashboard yet' }]}
      rowActions={({ thing }) => [
        ...(thing.possible.length ? [{ label: 'Change what screens may do', dialog: <Change thing={thing} /> }] : []),
        { label: 'Remove from screens', confirm: lossOf([thing], dashboardsOf(thing.usedBy)), done: `${nameOf(thing)} is removed`, onClick: () => change(() => ask(`things/${thing.name}`, undefined, 'DELETE')) },
      ]}
    />
  )
}

function Offers({ from, things }: { from: string, things: readonly Thing[] }) {
  const offers = useOffers(from)
  if (offers.error) return <Alert tone="danger" title="What it offers cannot be shown now" body={offers.error.message} action={{ label: 'Try again', onClick: () => offers.refetch() }} />
  const isChosen = (id: string) => things.some((one) => one.from === from && one.id === id)
  const left = offers.data?.filter(({ id }) => !isChosen(id))
  const isTwice = (label: string) => left!.filter((one) => one.label === label).length > 1
  const rows = left && byKind(left).flatMap(([kind, all]) => all.toSorted((one, other) => one.label.localeCompare(other.label)).map((offer) => ({
    offer, id: offer.id, label: offer.label, kind: capital(manyOf(kind)), detail: isTwice(offer.label) ? offer.id : null,
  })))
  const hasMany = (rows?.length ?? 0) > MANY
  return (
    <DataTable
      label="things to choose" query={{ ...offers, data: rows }} empty={{ title: 'Nothing more to choose', body: 'Your screens can use all that it offers.' }}
      search={hasMany ? ['label', 'id'] : []} filters={hasMany ? ['kind'] : []}
      columns={[{ key: 'label', header: 'Name', detail: 'detail' }, { key: 'kind', header: 'Kind' }]}
      bulkActions={(chosen) => [{ label: 'Use on screens', dialog: <Choose from={from} offers={chosen.map(({ offer }) => offer)} taken={things.map(({ name }) => name)} /> }]}
    />
  )
}

export function ConnectionPage() {
  const { name } = useParams<{ name: string }>()
  const [connections, things, dashboards] = [useConnections(), useThings(), useDashboards()]
  const change = useHomeChange()
  const connection = connections.data?.connections.find((one) => one.name === name)
  const dashboardsOf = (ids: readonly string[]) => ids.map((id) => dashboards.data?.find((one) => one.id === id)?.name ?? id)
  const query = {
    ...kept(connections), data: connection && things.data && { connection, all: things.data.things },
    error: connections.data && !connection ? new Error('There is no such connection.') : kept(connections).error ?? kept(things).error,
  }
  return (
    <DetailPage
      query={query}
      what="connection"
      back={{ label: 'Connections', href: '/connections' }}
      view={({ connection, all }) => {
        const kinds = connections.data!.kinds
        const source = kinds.find((one) => one.kind === connection.kind)!
        const [title, chosen] = [titleOf(connection, kinds), all.filter(({ from }) => from === name)]
        const forgets = source.fields.some(({ isSecret }) => isSecret) ? ' Its key is deleted too.' : ''
        return {
          title,
          status: stateOf(connection),
          body: title.startsWith(source.label) ? undefined : source.label,
          actions: [{
            label: 'Change settings',
            dialog: <SourceForm source={source} known={connection.fields} submit="Save" done={`${title} works with these settings`} onSave={(fields) => change(() => ask(`connections/${name}`, { fields }))} />,
          }],
          children: (
            <>
              <Lost queries={[connections, things, dashboards]} />
              {connection.state === 'away' && <Alert tone="danger" title={connection.problem ?? 'It does not answer.'} body="Your screens keep what they had. It comes back by itself, unless something in its settings is wrong." />}
              {chosen.length > 0 && <Section title="For your screens"><Chosen things={chosen} dashboardsOf={dashboardsOf} /></Section>}
              <Section title={chosen.length ? 'Choose more' : 'Choose what your screens may use'}><Offers from={name} things={all} /></Section>
              <Button intent="quiet" label="Remove connection" confirm={lossOf(chosen, dashboardsOf(connection.usedBy)) + forgets} done={`${title} is removed`}
                onClick={() => change(() => ask(`connections/${name}`, undefined, 'DELETE').then(() => navigate('/connections')))} />
            </>
          ),
        }
      }}
    />
  )
}
