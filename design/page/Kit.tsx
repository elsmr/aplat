import { useState } from 'react'
import type { ReactNode } from 'react'
import { Alert, Appearance, AppLogo, Ask, Button, columns, Connection, ExampleCard, Facts, Field, FieldRow, Form, Icon, List, Logo, notify, Orientation, Page, PageTitle, Popover, ready, Row, Screen, ScreenPage, Section, Segmented, Stage, State, Status, Tabs, Tag, Talk, Wall } from '../components/index.ts'
import type { ScreenModel } from '../components/index.ts'
import homeAssistant from '../logos/home-assistant.svg'
import spotify from '../logos/spotify.svg'
import glance from '../../kit/pictures/glance-trmnl.png'
import month from '../../kit/pictures/month-reterminal-e1003.png'
import week from '../../kit/pictures/week-kindle-paperwhite-3.png'
import tokens from '../tokens.css?raw'

const kitchen: ScreenModel = { name: 'Kitchen', pixels: [1872, 1404], inches: 10.3 }
const hallway: ScreenModel = { name: 'Hallway', pixels: [800, 480], inches: 7.5, housing: 'dark' }
const bedroom: ScreenModel = { name: 'Bedroom', pixels: [1072, 1448], inches: 6, housing: 'dark', chin: true }
const wall = [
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
  const [way, turn] = useState<'landscape' | 'portrait'>('landscape')
  const [every, setEvery] = useState('10')
  return (
    <>
      <Part name="Segmented" use="One choice out of a few, all visible."><Segmented label="It turns" value={every} onChange={setEvery} options={[{ value: '0', label: 'By hand' }, { value: '10', label: 'Every 10 minutes', hint: 'as now' }, { value: '60', label: 'Every hour' }]} /></Part>
      <Part name="Orientation" use="Which way up a screen hangs."><Orientation value={way} onChange={turn} /></Part>
    </>
  )
}

function Talking() {
  const [open, setOpen] = useState('3')
  return (
    <Talk
      open={open} onOpen={setOpen} className="max-w-md"
      turns={[
        { id: '1', said: 'The time and the date, and below it this month', when: 'Thursday, Claude Code', reply: 'It turns at midnight by itself.', children: <Button label="Go back to this" intent="primary" onClick={say('This is the newest again')} /> },
        { id: '2', said: 'Show the numbers of the weeks', when: '10:26, on Kitchen now', reply: 'They are on the left, small and grey.' },
        { id: '3', said: 'Larger numbers, and the birthdays', when: '10:40', isWorking: true, steps: ['Looking at your screens', 'Changing the page', 'Looking at it on Kitchen'] },
      ]}
    />
  )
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
    <Part name="Ask" use="Where someone says what they want in their own words, or finds something while they type.">
      <Ask label="Say what it should show, and when" send="Make it" onSend={notify} className="w-full" /><Ask label="What should change?" send="Send" value="Larger numbers" onStop={say('Stopped')} className="w-full" />
    </Part>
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
      <div className="flex flex-wrap items-end gap-8">{wall.map(({ screen, picture }) => <Screen key={screen.name} screen={screen} picture={picture} within={['18rem', '14rem']} />)}<Screen bare screen={kitchen} picture={month} within={['18rem', '14rem']} /></div>
    </Part>
    <Part name="Wall" use="All screens of a home, each leading to what it shows."><Wall screens={wall} add={{ label: 'Add a screen', href: '/screens/add' }} className="w-full" /></Part>
    <Part name="ExampleCard" use="A dashboard to start from."><ExampleCard title="Only when it matters" body="Be a quiet clock. Only when the washing is done, say so, big." picture={glance} needs={[{ name: 'Home Assistant', logo: homeAssistant }]} onClick={say('Your agent starts')} className="max-w-80" /></Part>
    <Part name="Talk" use="What someone asked an agent for, where each turn is a version to look at."><Talking /></Part>
    <Part name="Connection and AppLogo" use="An app that brings data, to connect or to end that.">
      <Connection name="Spotify" logo={spotify} what="What is playing, playlists" action={{ label: 'Connect', onClick: say('Spotify is connected') }} />
      <Connection name="Home Assistant" logo={homeAssistant} what="Lights, doors, climate, energy" isConnected action={{ label: 'Disconnect', confirm: 'Its key is deleted here.', onClick: say('Home Assistant is disconnected') }} />
      <AppLogo src={spotify} name="Spotify" className="size-4.25" />
    </Part>
    <Part name="Alert" use="Stays on the page. What came of an action is a message, with notify().">
      <Alert title="It asks for more than you said yes to" body="It goes on without that until you say yes." action={{ label: 'See what it asks', href: '/' }} className="w-full" />
      <Alert tone="success" title="All screens have the new version" className="w-full" /><Alert tone="warning" title="The newest version stays white" className="w-full" /><Alert tone="danger" title="Aplat does not answer" body="Check that it is on." className="w-full" />
    </Part>
    <Part name="Status" use="One line that changes by itself. Screen readers hear it."><Status>It is connected</Status><Status tone="success">The new version works</Status><Status tone="warning">Battery 12%</Status><Status tone="danger">Away since 07:22</Status></Part>
    <Part name="State" use="Around what comes from the server: it is loading, there, empty, or it failed.">
      <div className="grid w-full gap-8 md:grid-cols-3">
        <div><State query={waiting} what="screens" lines={3}>{() => null}</State></div><State query={{ ...waiting, error: new Error() }} what="screens">{() => null}</State>
        <State query={ready([])} what="apps" empty={{ title: 'Nothing yet', body: 'Time and date work without anything.' }}>{() => null}</State>
      </div>
    </Part>
    <Part name="App, Page, ScreenPage and Stage" use="The frames. App is around this page, and this page is a Page. ScreenPage is about one screen, Stage is as high as the window.">
      <div className="flex gap-5.5"><Button label="See a ScreenPage" href="/screens/kitchen" /><Button label="See a Stage" href="/screens/add" /></div>
    </Part>
  </Page>
)

export const OneScreen = () => (
  <ScreenPage title="Kitchen" screen={kitchen} picture={month} moves="kitchen" about={<><p>Shows Month</p><Status>It is connected</Status><Button label="Back to the kit" intent="primary" href="/" className="mt-3" /></>}>
    <Section title="On Kitchen"><p>What else there is to know and to do.</p></Section>
  </ScreenPage>
)
export const OneStage = () => (
  <Stage title="Month">
    <div className={columns}>
      <div className="flex min-h-0 flex-col gap-5"><PageTitle /><Talking /><Button label="Back to the kit" href="/" /></div>
      <div className="@container"><Screen screen={kitchen} picture={month} within={['100cqw', 'var(--high)']} /></div>
    </div>
  </Stage>
)
