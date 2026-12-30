import { useState } from 'react'
import { Button, Card, Cards, CardsLoading, Field, FileButton, Form, List, Page, Row, Section, State } from '@elsmr/aplat-design'
import { asText, useChange, useDeleted, useDrawing, useExamples, useScreens } from '../api.ts'
import { noScreen, tonesOf } from '../hardware.ts'
import { go } from '../moving.ts'
import { keptWith } from '../parts/Lost.tsx'
import type { Answers, Example, Screen, Several } from '../words.ts'

function BuiltIn({ example: { id, name }, screen }: { example: Example, screen: Pick<Screen, 'model' | 'panel'> }) {
  const change = useChange()
  const install = async () => { void go(`dashboards/${(await change<Answers['POST dashboards']>('dashboards', { example: id })).id}`) }
  return <Card title={name} picture={useDrawing(`_example.${id}`, screen.panel)} pixels={[screen.panel.width, screen.panel.height]} tones={tonesOf(screen)} action={<Button label="Install" name={name} onClick={install} className="h-8.5 self-center" />} />
}

type Source = { address: string } | { zip: string }
const base64Of = async (file: File) => (await asText(file)).split(',')[1]
/** Nothing is saved by looking at one, and no app is asked. */
function FromAddress() {
  const change = useChange()
  const [several, setSeveral] = useState<{ from: Source, folders: Several['folders'] }>()
  const open = async (from: Source, folder?: string) => {
    const found = await change<Answers['POST shared']>('shared', { ...from, folder })
    if ('folders' in found) return setSeveral({ from, folders: found.folders })
    await go(`dashboards/shared/${found.id}`)
  }
  return (
    <Section title="From GitHub" className="max-w-170">
      <div className="flex items-start gap-3">
        <Form<{ address: string }> values={{}} submit="Look" onSubmit={({ address }) => { setSeveral(undefined); return open({ address }) }} className="min-w-0 max-w-none flex-1 flex-row flex-wrap items-start gap-x-3 gap-y-2 [&_label]:sr-only"><Field name="address" label="Address of a repository" placeholder="github.com/ada/walls" maxLength={500} className="min-w-0 flex-1" /></Form>
        <FileButton label="Install a zip" icon="file" iconOnly accept=".zip" onChoose={async ([file]) => { setSeveral(undefined); await open({ zip: await base64Of(file) }) }} />
      </div>
      {several && <List label="There are several in it">{several.folders.map(({ folder, name, about }) => <Row key={folder} title={name} note={about}><Button label="Look" name={name} onClick={() => open(several.from, folder)} /></Row>)}</List>}
    </Section>
  )
}

/** What someone deleted is only out of sight. */
function Deleted() {
  const change = useChange()
  const { data } = useDeleted()
  if (!data?.length) return null
  return <Section title="Deleted" className="max-w-170"><List>{data.map(({ id, name }) => <Row key={id} title={name}><Button label="Put it back" name={name} done={`${name} is back`} onClick={() => change(`dashboards/${id}/put-back`)} /></Row>)}</List></Section>
}

/** Every way to get a dashboard that is ready. */
export function InstallPage() {
  const [examples, screens] = [useExamples(), useScreens()]
  const screen = screens.data?.[0] ?? noScreen
  return (
    <Page title="Install a dashboard" back={{ label: 'Dashboards', href: 'dashboards' }} className="gap-y-9">
      <FromAddress />
      <Section title="Built in">
        <State query={keptWith(examples, screens)} what="dashboards" like={<CardsLoading count={6} pixels={[screen.panel.width, screen.panel.height]} />}>{(all) => <Cards label="Built in">{all.map((one) => <li key={one.id}><BuiltIn example={one} screen={screen} /></li>)}</Cards>}</State>
      </Section>
      <Deleted />
    </Page>
  )
}
