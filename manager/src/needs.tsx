import { Alert, Button, DataTable, Details, Field, Form, ready, Section, State } from 'etikit'
import { ask, useHomeChange, useThings } from './api.ts'
import { kept } from './parts.tsx'
import { byKind, capital, forbiddenBy, isAllowed, isChange, listOf, manyOf, nameOf, rightOf, rightsOf, wordFor } from './words.ts'
import type { Dashboard, Need, Thing } from './words.ts'

type Wish = { thing: string, can: readonly string[] } | null
const useConnect = (dashboard: string) => {
  const change = useHomeChange()
  return (wishes: Record<string, Wish>) => change(() => ask(`dashboards/${dashboard}/needs`, wishes))
}

type Proposal = { need: Need, thing: Thing }
const proposalsFor = (needs: readonly Need[], things: readonly Thing[]): Proposal[] => needs.flatMap((need) => {
  const thing = things.find(({ name }) => name === need.suggestion)
  return thing ? [{ need, thing }] : []
})

function Accept({ dashboard, proposals }: { dashboard: string, proposals: readonly Proposal[] }) {
  const connect = useConnect(dashboard)
  const mayGet = ({ need, thing }: Proposal) => need.can.filter((right) => thing.can.includes(right))
  const rights = [...new Set(proposals.flatMap(mayGet))]
  const save = (values: Record<string, unknown>) => connect(Object.fromEntries(proposals.map((one) =>
    [one.need.name, { thing: one.thing.name, can: mayGet(one).filter((right) => values[right]) }])))
  return (
    <Form submit={`Connect ${proposals.length} things`} done="Connected" values={{}} onSubmit={save}>
      <p className="text-base text-muted-foreground">Each place on the dashboard gets the thing next to it.</p>
      <Details items={proposals.map(({ need, thing }) => ({ label: nameOf(need), value: nameOf(thing) }))} />
      {rights.length > 0 && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">What may this dashboard do?</legend>
          {rights.map((right) => (
            <Field key={right} type="checkbox" optional name={right} label={capital(rightOf(right))} hint={listOf(proposals.filter((one) => mayGet(one).includes(right)).map(({ need }) => nameOf(need)))} />
          ))}
        </fieldset>
      )}
    </Form>
  )
}

/** Those of one kind, that fit the same things. */
function Group({ dashboard, kind, needs, fitting }: { dashboard: string, kind: string, needs: readonly Need[], fitting: readonly Thing[] }) {
  const connect = useConnect(dashboard)
  const asked = [...new Set(needs.map(({ can }) => rightsOf(can)))]
  const proposals = proposalsFor(needs, fitting)
  const rows = needs.map((need) => {
    const chosen = fitting.find(({ name }) => name === need.thing)
    return {
      need, chosen, id: need.name, name: nameOf(need), thing: chosen?.name ?? '',
      forbidden: chosen ? forbiddenBy(chosen, need) : [], proposal: proposals.some((one) => one.need === need),
      asks: asked.length > 1 && need.can.length ? `Asks to ${rightsOf(need.can)}` : null,
      may: chosen && need.can.length ? isAllowed(need) : null,
    }
  })
  return (
    <DataTable
      label={manyOf(kind)} query={ready(rows)} empty={{ title: '' }}
      columns={[
        {
          key: 'name', header: 'On the dashboard', detail: 'asks',
          cell: ({ name, chosen, forbidden }) => (forbidden.length
            ? <span className="flex flex-col">{name}<a href={`/connections/${chosen!.from}`} className="link rounded-md text-xs font-normal">No screen may {rightsOf(forbidden)} {nameOf(chosen!)} yet</a></span>
            : name),
        },
        {
          key: 'thing', header: 'In your home', empty: 'Not connected',
          options: [{ value: '', label: 'Not connected' }, ...fitting.map((one) => ({ value: one.name, label: nameOf(one) }))],
          onChange: ({ need }, thing) => connect({ [need.name]: thing ? { thing, can: [] } : null }),
        },
        ...(asked.some(Boolean) ? [{
          key: 'may' as const, header: asked.length === 1 ? `May ${asked[0]}` : 'Allowed',
          editable: ({ need, chosen, forbidden }: typeof rows[number]) => !!chosen && need.can.length > 0 && !forbidden.length,
          onChange: ({ need, chosen }: typeof rows[number], may: boolean) => connect({ [need.name]: { thing: chosen!.name, can: may ? need.can : [] } }),
        }] : []),
        ...(proposals.length ? [{
          key: 'proposal' as const, header: 'Proposal',
          cell: ({ need, proposal }: typeof rows[number]) => proposal && (
            <Button intent="quiet" className="-ml-3" label={`Use ${nameOf({ name: need.suggestion! })}`} onClick={() => connect({ [need.name]: { thing: need.suggestion!, can: [] } })} />
          ),
        }] : []),
      ]}
    />
  )
}

function Groups({ dashboard, needs, things }: { dashboard: string, needs: readonly Need[], things: readonly Thing[] }) {
  const groups = byKind(needs).map(([kind, those]) => ({ kind, those, fitting: things.filter((one) => one.kind === kind), title: capital(those.length === 1 ? wordFor(kind) : manyOf(kind)) }))
  const nothingFits = groups.filter(({ fitting }) => !fitting.length)
  return (
    <div className="flex flex-col gap-8">
      {groups.filter(({ fitting }) => fitting.length).map(({ kind, those, fitting, title }) => (
        <Section key={kind} title={title}><Group dashboard={dashboard} kind={kind} needs={those} fitting={fitting} /></Section>
      ))}
      {nothingFits.length > 0 && (
        <Section title="Nothing chosen for these yet" actions={[{ label: 'Choose at connections', href: '/connections' }]}>
          <Details items={nothingFits.map(({ those, title }) => ({ label: title, value: listOf(those.map(nameOf)) }))} />
        </Section>
      )}
    </div>
  )
}

export function Messages({ dashboard: { id, messages: { can, problem } } }: { dashboard: Dashboard }) {
  const change = useHomeChange()
  return (
    <Section title="Messages">
      <DataTable
        label="messages" query={ready([{ id, name: 'Messages for its screen', may: !problem }])} empty={{ title: '' }}
        columns={[
          { key: 'name', header: 'On the dashboard' },
          { key: 'may', header: `May ${rightsOf(can)}`, editable: () => true, onChange: (_, may: boolean) => change(() => ask(`dashboards/${id}/messages`, { can: may ? can : [] })) },
        ]}
      />
    </Section>
  )
}

export function Needs({ dashboard: { id, needs } }: { dashboard: Dashboard }) {
  const query = kept(useThings())
  const [waiting, others] = [true, false].map((is) => needs.filter(({ problem }) => !!problem === is))
  if (!needs.length) return <Section title="What it needs"><p className="text-base text-muted-foreground">Nothing. It works by itself.</p></Section>
  return (
    <State query={query} what="things">
      {({ mayChange, things }) => {
        const proposals = proposalsFor(needs, things)
        if (!things.length) return (
          <Section title="Connect your home first" body={`This dashboard can show ${listOf(byKind(needs).map(([kind]) => manyOf(kind)))}. Connect where they come from, then choose here what goes where.`}>
            <Button intent="primary" label="Go to connections" href="/connections" />
          </Section>
        )
        return (
          <>
            {!mayChange && needs.some((need) => isAllowed(need) && need.can.some(isChange)) && (
              <Alert title="Screens may not change anything now" body="What you allow here works once you turn that on." action={{ label: 'Go to the switch', href: '/connections' }} />
            )}
            {proposals.length > 1 && (
              <Alert title={`${proposals.length} things in your home have the same name as on this dashboard`} action={{ label: 'Accept all proposals', dialog: <Accept dashboard={id} proposals={proposals} /> }} />
            )}
            {waiting.length > 0 && <Section title="Waits for you"><Groups dashboard={id} needs={waiting} things={things} /></Section>}
            {others.length > 0 && <Section title={waiting.length ? 'The rest' : 'What it shows'}><Groups dashboard={id} needs={others} things={things} /></Section>}
          </>
        )
      }}
    </State>
  )
}
