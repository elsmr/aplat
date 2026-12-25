import { Field, Form, List, Page, ready, Section, State } from 'etikit'
import { ask, useConnections, useHomeChange, useThings } from '../api.ts'
import { kept, Lost } from '../parts.tsx'
import { aboutOf, stateOf, titleOf } from '../words.ts'
import type { Connection, Source } from '../words.ts'

const Sources = ({ sources }: { sources: readonly Source[] }) => (
  <List label="what you can connect" query={ready(sources.map((source) => ({ ...source, id: source.kind })))} empty={{ title: '' }} item={(source) => ({
    title: source.label,
    body: aboutOf(source),
    actions: [{ label: 'Connect', href: `/connections/add/${source.kind}` }],
  })} />
)

function MayChange() {
  const things = useThings()
  const change = useHomeChange()
  return (
    <State query={kept(things)} what="what screens may do" lines={2}>
      {({ mayChange }) => (
        <Form autosave values={{ mayChange }} onSubmit={(values: { mayChange: boolean }) => change(() => ask('things', values))}>
          <Field type="switch" name="mayChange" label="Screens may change things" hint="When this is on, a touch on a screen really does something at home, like dimming a lamp, but only what you allowed that dashboard." />
        </Form>
      )}
    </State>
  )
}

const bodyOf = ({ state, problem, things }: Connection) =>
  (state === 'away' && problem ? problem : things.length ? `${things.length} ${things.length === 1 ? 'thing' : 'things'} for your screens` : 'Choose what your screens may show.')

export function ConnectionsPage() {
  const query = useConnections()
  return (
    <Page title="Connections">
      <Lost queries={[query]} />
      <State query={kept(query)} what="connections">
        {({ connections, kinds }) => (connections.length ? (
          <div className="flex flex-col gap-10">
            <List label="connections" query={ready(connections.map((one) => ({ ...one, id: one.name })))} empty={{ title: '' }} item={(one) => ({
              title: titleOf(one, kinds),
              href: `/connections/${one.name}`,
              body: bodyOf(one),
              status: stateOf(one),
            })} />
            <MayChange />
            <Section title="Connect something else"><Sources sources={kinds} /></Section>
          </div>
        ) : (
          <Section title="What should your screens show?" body="Connect the place it comes from. Then you choose what your screens get to see, and nothing else ever reaches them.">
            <Sources sources={kinds} />
          </Section>
        ))}
      </State>
    </Page>
  )
}
