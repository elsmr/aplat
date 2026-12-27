import { useState } from 'react'
import { Alert, Button, Connection as Row, Field, Form } from 'aplat-design'
import type { Action } from 'etikit/behaviour'
import { useChange } from '../api.ts'
import { logoOf } from '../logos.ts'
import { when, withStart } from '../words.ts'
import type { App, Connection } from '../words.ts'

type Filled = { address?: string, key?: string, who?: string }
type Answer = Partial<Connection> & { signIn?: string }

/** Only what this app needs. After a sign-in the app is there by itself. */
function Needs({ app, onDone }: { app: Pick<App, 'id' | 'name' | 'connect' | 'address' | 'key' | 'where'>, onDone: () => void }) {
  const change = useChange()
  const [signIn, setSignIn] = useState<string>()
  const isCalendar = app.connect === 'calendar'
  const wantsSignIn = app.connect === 'sign-in'
  const wantsAddress = app.address.includes('{address}')
  const connect = async ({ address, key, who }: Filled) => {
    const answer = await change<Answer>('connections', {
      app: app.id, ...(isCalendar ? { fields: { calendars: { [who!.trim()]: address!.trim() } } } : { ...(wantsAddress && { address: withStart(address!) }), ...(key && { key }) }),
    })
    if (answer.signIn) setSignIn(answer.signIn)
    else onDone()
  }
  if (signIn) return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-muted-foreground">{app.name} asks in a new tab whether Aplat may use it. Come back here afterwards.</p>
      <Button label={`Sign in to ${app.name}`} intent="primary" onClick={() => { window.open(signIn, '_blank', 'noopener') }} />
    </div>
  )
  return (
    <Form<Filled> submit={wantsSignIn ? 'Sign in' : 'Connect'} onSubmit={connect} className="gap-3">
      {isCalendar && <Field name="who" label="Whose calendar" hint="Such as Noor, or Family" maxLength={40} />}
      {isCalendar && <Field name="address" type="password" label="Its secret address" hint="It starts with https:// or webcal://. Whoever has it can read the calendar, so it is never shown again." maxLength={2000} />}
      {!isCalendar && wantsAddress && <Field name="address" label={`Where ${app.name} is`} hint="As in your browser, like 192.168.0.5:8123" maxLength={500} />}
      {!isCalendar && !wantsSignIn && app.key && <Field name="key" type="password" label={app.key.label} hint={app.key.help} maxLength={4000} />}
      {isCalendar && app.where?.map(({ name, steps, help }) => (
        <details key={name} className="text-[0.94em]"><summary className="cursor-pointer font-medium">Where it is in {name}</summary><ol className="mt-1.5 ml-5 list-decimal space-y-1 text-muted-foreground">{steps.map((step) => <li key={step}>{step}</li>)}</ol><a href={help} target="_blank" rel="noreferrer" className="link">More at {name}</a></details>
      ))}
    </Form>
  )
}

/** An app to connect, right where someone needs it. */
export function Connect({ app, moves, onConnected }: { app: App, moves?: string, onConnected?: () => void }) {
  const change = useChange()
  const [isAsked, ask] = useState(false)
  const isPlain = app.connect !== 'calendar' && app.connect !== 'sign-in' && !app.address.includes('{address}') && !app.key
  const action: Action = { label: app.connect === 'sign-in' ? 'Sign in' : 'Connect', ...(isPlain ? { done: `${app.name} is connected` } : {}), onClick: async () => { if (!isPlain) return ask(true); await change('connections', { app: app.id }); onConnected?.() } }
  return (
    <Row name={app.name} logo={logoOf(app.id)} what={app.what} moves={moves} action={action}>
      {isAsked && <div className="flex flex-col items-start gap-1 [&>form]:w-full"><Needs app={app} onDone={() => { ask(false); onConnected?.() }} /><Button label="Not now" intent="quiet" onClick={() => ask(false)} /></div>}
    </Row>
  )
}

const stateOf = ({ state, awaySince, problem }: Connection) =>
  ({ works: null, unused: null, starting: 'Starting', away: `Away${awaySince ? ` since ${when(awaySince)}` : ''}. ${problem ?? ''}`, 'signed-out': problem ?? 'Its sign-in is over.' })[state]

/** An app that is connected, what is wrong with it, and how to end that. `usedBy` are the names of dashboards. */
export function Connected({ connection, app, usedBy, moves }: { connection: Connection, app: App | undefined, usedBy: readonly string[], moves?: string }) {
  const change = useChange()
  const [isAsked, ask] = useState(false)
  const { name, id, title, fields } = connection
  const calendars = Array.isArray(fields.calendars) ? fields.calendars as string[] : []
  const [problem, isBroken] = [stateOf(connection), ['away', 'signed-out'].includes(connection.state)]
  const again = app ?? { id, name: title, connect: 'sign-in', address: '', key: null }
  const loss = `${usedBy.length ? `${usedBy.join(', ')} will show made-up data then.` : 'No dashboard uses it.'} Its key is deleted here.`
  return (
    <div>
      <Row
        name={title} logo={logoOf(id)} moves={moves} isConnected
        what={problem ?? (calendars.length ? calendars.join(', ') : app?.what ?? 'Connected by its address')}
        action={{ label: 'Disconnect', confirm: loss, done: `${title} is disconnected`, onClick: () => change(`connections/${name}`, {}, 'DELETE') }}
      />
      {isBroken && !isAsked && <Button label={connection.state === 'signed-out' ? 'Sign in again' : 'Connect it again'} onClick={() => ask(true)} />}
      {calendars.length > 0 && !isAsked && <Button label="Add a calendar" onClick={() => ask(true)} />}
      {isAsked && <div className="py-3">{!app && connection.state !== 'signed-out' ? <Alert title="Disconnect it and paste its address again" /> : <Needs app={connection.state === 'signed-out' ? { ...again, connect: 'sign-in', address: '' } : again} onDone={() => ask(false)} />}<Button label="Not now" intent="quiet" onClick={() => ask(false)} /></div>}
    </div>
  )
}
