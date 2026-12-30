import { useState } from 'react'
import type { ReactNode } from 'react'
import { Alert, Appearance, AppLogo, Button, Card, Cards, CardsLoading, Connection, DayBar, Dropdown, Facts, Field, FieldRow, Form, Icon, List, Logo, notify, Page, Popover, ready, Row, RowsLoading, Screen, Search, Section, Segmented, Shelf, Sortable, State, Status, Steps, StepsLoading, Tabs, Tag } from '../components/index.ts'
import type { ScreenModel } from '../components/index.ts'
import spotify from '../logos/spotify.svg'
import glance from '../../kit/pictures/glance-trmnl.png'
import month from '../../kit/pictures/month-reterminal-e1003.png'
import week from '../../kit/pictures/week-kindle-paperwhite-3.png'
import tokens from '../tokens.css?raw'

const kitchen: ScreenModel = { name: 'Kitchen', pixels: [1872, 1404], inches: 10.3 }
const hallway: ScreenModel = { name: 'Hallway', pixels: [800, 480], inches: 7.5, housing: 'dark' }
const bedroom: ScreenModel = { name: 'Bedroom', pixels: [1072, 1448], inches: 6, housing: 'dark', chin: true }
const all = [
  { screen: kitchen, picture: month, says: 'Month', href: '/screens/kitchen' }, { screen: hallway, picture: glance, says: 'Only when it matters', href: '/screens/hallway' },
  { screen: bedroom, picture: week, says: 'Our week', href: '/screens/bedroom' },
]
const colours = [...new Set(tokens.match(/--kit-[a-z-]+(?=: #)/g))]
const say = (text: string) => () => notify(text)
const fail = async () => { throw new Error('The screen has no room for this.') }
const waiting = { data: undefined, error: null, isPending: true, refetch: say('Asked again') }

/** One component: when to use it, and how it looks. */
const Part = ({ name, use, children }: { name: string; use: string; children: ReactNode }) => (
  <Section title={name} body={use} className="border-t pt-6"><div className="flex flex-col items-start gap-6">{children}</div></Section>
)

function Choosing() {
  const [order, sort] = useState(['Home', 'Month', 'Photo'])
  const [every, setEvery] = useState('10')
  const [part, openPart] = useState(1)
  return (
    <>
      <Part name="Segmented" use="One choice out of a few, all visible."><Segmented label="It turns" value={every} onChange={setEvery} options={[{ value: '0', label: 'By hand' }, { value: '10', label: 'Every 10 minutes', hint: 'as now' }, { value: '60', label: 'Every hour' }]} /></Part>
      <Part name="Dropdown" use="One choice out of many, outside a form."><Dropdown label="It turns" value={every} onChange={setEvery} options={[{ value: '0', label: 'By hand' }, { value: '10', label: 'Every 10 minutes' }, { value: '60', label: 'Every hour' }]} /></Part>
      <Part name="DayBar" use="What is on when, on one day. The start of each can be dragged, or moved with the arrow keys."><div className="w-full"><DayBar label="A day" step={15} blocks={[{ at: 0, name: 'Month', from: '00:00' }, { at: 420, name: 'Home', from: '07:00' }, { at: 1290, name: 'Photo', from: '21:30' }]} open={part} onOpen={openPart} onMove={() => {}} onDone={() => {}} /></div></Part>
      <Part name="Sortable" use="A list that someone puts in order, by dragging or with the arrow keys."><div className="w-full max-w-lg"><Sortable label="Order" items={order.map((id) => ({ id, name: id }))} onSort={sort}>{(id) => id}</Sortable></div></Part>
    </>
  )
}

function Finding() {
  const [text, find] = useState('')
  return <Search label="Search apps" value={text} onChange={find} className="w-full" />
}

/** All of the kit on one page. A new component gets a Part here. */
export const Kit = () => (
  <Page title="The kit of Aplat" body="All components, with when to use each. brand.md says what makes them ours.">
    <Section title="Colours" body="From tokens.css, also in dark.">
      <ul className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">{colours.map((name) => <li key={name} className="flex items-center gap-3 text-xs"><span style={{ background: `var(${name})` }} className="size-9 shrink-0 rounded-md ring-1 ring-border" />{name.slice(6)}</li>)}</ul>
    </Section>
    <Section title="Type">
      <p className="font-heading text-xl">Title of a page, text-xl</p><p className="font-heading text-lg">Title of a part, text-lg</p><p className="font-medium">Names and buttons, font-medium</p>
      <p>All that is read, text-base. <a href="/" className="link">A link in it</a>.</p><p className="text-xs text-muted-foreground">Names of fields and hints, text-xs</p><p className="font-mono text-xs">What someone copies, font-mono</p>
    </Section>
    <Part name="Logo" use="Once on a page. Only the mark where it would be under 60 pixels wide."><Logo className="h-14" /><Logo markOnly className="h-6" /></Part>
    <Part name="Button" use="Something happens when you press it. One main one on a page, the usual ones have an edge, quiet ones stand in a row. What everybody knows has an icon, and iconOnly where words are too many. With confirm it asks first.">
      <div className="flex flex-wrap items-center gap-x-5.5 gap-y-3">
        <Button label="Main" intent="primary" onClick={say('Done')} /><Button label="Usual" onClick={say('Done')} /><Button label="Quiet" intent="quiet" onClick={say('Done')} />
        <Button label="Slow" intent="primary" onClick={() => new Promise((done) => setTimeout(done, 2000))} done="That took a while" /><Button label="Fails" onClick={fail} /><Button label="Delete Month" confirm="It goes off Kitchen. Its versions stay, so you can put it back." onClick={say('Month is deleted')} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button label="Add a screen" icon="add" intent="primary" onClick={say('Done')} /><Button label="Configure" icon="configure" onClick={say('Done')} /><Button label="Download" icon="download" onClick={say('Done')} />
        <Button label="Copy" icon="copy" iconOnly onClick={say('Copied')} /><Button label="Take off" icon="takeOff" iconOnly intent="quiet" onClick={say('Done')} />
      </div>
    </Part>
    <Part name="Tag" use="One or two words about the thing beside it. Never a sentence, and never to press."><div className="flex flex-wrap items-center gap-2"><Tag>Built in</Tag><Tag look="line">Untested</Tag><Tag look="ink">Update</Tag></div></Part>
    <Part name="Popover" use="Links and actions that are seldom needed. By pointing, by a press and by keyboard. An action in it can ask first.">
      <div className="flex flex-wrap items-center gap-2">
        <Popover label="On 1 screen" icon="screen" intent="quiet" onHover align="start" items={[{ label: 'Kitchen', icon: 'chosen', href: '/screens/kitchen', tag: 'Now' }, { label: 'Show on Hallway', icon: 'add', onClick: say('It is on Hallway') }]} />
        <Popover label="More" icon="more" iconOnly align="start" items={[{ label: 'View source', href: 'https://github.com/elsmr/aplat' }, { label: 'Delete', icon: 'delete', confirm: 'Its versions stay, so you can put it back.', onClick: say('It is deleted') }]} />
      </div>
    </Part>
    <Part name="Search" use="Finds things while someone types."><Finding /></Part>
    <Part name="Steps" use="What to do, one after the other."><Steps items={[{ title: 'Give this to your agent', content: <p>Any agent will do.</p> }, { title: 'Watch it here', content: <p>It says what it does.</p> }]} /></Part>
    <Part name="Form and Field" use="Values with a name. Sent together, or each change by itself with autosave. In rows for settings.">
      <div className="grid w-full gap-x-16 gap-y-8 md:grid-cols-2">
        <Form submit="Add screen" done="It is there" values={{ shades: '16', across: 1200, inches: 9.7 }} onSubmit={() => {}}>
          <Field name="name" label="Name" hint="As you call the room" /><Field name="key" label="Key" type="password" />
          <FieldRow><Field name="across" label="Pixels wide" type="number" min={200} max={4000} /><Field name="inches" label="Inches" type="number" min={2} max={60} step={0.1} /></FieldRow>
          <Field name="shades" label="Shades of grey" type="segmented" options={['2', '4', '16']} />
          <Field name="room" label="Room" type="select" options={['Kitchen', 'Hallway', 'Bedroom']} />
          <Field name="hour" label="At, with a search" type="select" options={Array.from({ length: 24 }, (_, i) => `${i}:00`)} />
        </Form>
        <div className="flex flex-col gap-8">
          <Form autosave values={{ touch: true }} onSubmit={() => {}}><Field name="touch" label="You can press things on it" type="switch" /></Form>
          <Form autosave rows values={{ name: 'Kitchen', left: 'Next dashboard', sound: 'Off' }} onSubmit={() => {}}><Field name="name" label="Name" /><Field name="left" label="Left button" type="select" options={['Previous dashboard', 'Next dashboard']} /><Field name="sound" label="Tap sound" type="segmented" options={['Off', '1', '2']} hint="Tap the screen to hear it." /></Form>
          <Form submit="Fails" values={{ name: 'Kitchen' }} onSubmit={fail}><Field name="name" label="Name" /></Form>
        </div>
      </div>
    </Part>
    <Part name="Appearance" use="Light, dark, or what the computer has. Once, in the settings."><Appearance /></Part>
    <Part name="List, Row and Facts" use="Things below each other, and what there is to know of one thing.">
      <List className="w-full max-w-lg"><Row before={<Icon name="screen" />} title="Firefox on Mac" note="This browser"><Button label="Remove" icon="takeOff" iconOnly intent="quiet" onClick={say('Removed')} /></Row><Row title="Month" href="/"><Tag>Now</Tag></Row></List>
      <Facts className="w-full max-w-lg" items={[{ label: 'Model', value: 'reTerminal E1003' }, { label: 'Version', value: <>1.4.0<Tag>Newest</Tag></> }]} />
    </Part>
    <Choosing />
    <Part name="Tabs" use="Parts of one page of which one shows."><Tabs label="Preview on" className="w-full" items={[{ label: 'Kitchen', icon: 'screen', content: 'What Kitchen shows' }, { label: 'Hallway', content: 'What Hallway shows' }]} /></Part>
    <Part name="Screen" use="One screen with what it shows, drawn to scale. Bare where only the dashboard counts.">
      <div className="flex flex-wrap items-end gap-8">{all.map(({ screen, picture }) => <Screen key={screen.name} screen={screen} picture={picture} within={['18rem', '14rem']} />)}<Screen bare screen={kitchen} picture={month} within={['18rem', '14rem']} /></div>
    </Part>
    <Part name="Shelf" use="All screens of a home, each leading to its page. Many of them scroll sideways."><Shelf screens={all} className="w-screen" /></Part>
    <Part name="Card and Cards" use="Dashboards side by side."><div className="w-full"><Cards><li><Card title="Month" picture={month} pixels={kitchen.pixels} href="/"><Tag>Built in</Tag>On 1 screen</Card></li><li><Card title="Only when it matters" picture={glance} pixels={hallway.pixels} action={<Button label="Install" onClick={say('It is there')} />} /></li></Cards></div></Part>
    <Part name="Bone, and what is made of it" use="In the place of what loads, in its shape. For the like of a State. A picture does it by itself, and has a sign when there is none.">
      <div className="grid w-full gap-8 md:grid-cols-2"><RowsLoading /><StepsLoading count={2} /></div><div className="w-full"><CardsLoading pixels={kitchen.pixels} hasTags /></div>
      <div className="flex flex-wrap items-end gap-8">{[undefined, null].map((picture) => <Screen key={String(picture)} screen={hallway} picture={picture} within={['18rem', '14rem']} />)}</div>
    </Part>
    <Part name="Connection and AppLogo" use="An app that brings data, to connect.">
      <Connection name="Spotify" logo={spotify} what="What is playing, playlists" action={{ label: 'Connect', onClick: say('Spotify is connected') }} />
      <AppLogo src={spotify} name="Spotify" className="size-4.25" />
    </Part>
    <Part name="Alert" use="Stays on the page. What came of an action is a message, with notify().">
      <Alert title="It asks for more than you said yes to" body="It goes on without that until you say yes." action={{ label: 'See what it asks', href: '/' }} className="w-full" />
      <Alert tone="success" title="All screens have the new version" className="w-full" /><Alert tone="warning" title="The newest version stays white" className="w-full" /><Alert tone="danger" title="Aplat does not answer" body="Check that it is on." className="w-full" />
    </Part>
    <Part name="Status" use="One line that changes by itself. Screen readers hear it."><Status>It is connected</Status><Status tone="success">The new version works</Status><Status tone="warning">Battery 12%</Status><Status tone="danger">Away since 07:22</Status></Part>
    <Part name="State" use="Around what comes from the server: it is loading, there, empty, or it failed. While it loads it has the shape of what comes, with like, and that is only seen after 300 ms.">
      <div className="grid w-full gap-8 md:grid-cols-3">
        <div><State query={waiting} what="screens">{() => null}</State></div><State query={{ ...waiting, error: new Error('Aplat does not answer. Check that it is on.') }} what="screens">{() => null}</State>
        <State query={ready([])} what="apps" empty={{ title: 'Nothing yet', body: 'Time and date work without anything.' }}>{() => null}</State>
      </div>
    </Part>
  </Page>
)
