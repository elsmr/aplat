import { useState } from 'react'
import { Button, Connection as Row, Field, Form } from '@elsmr/aplat-design'
import type { Action } from '@elsmr/aplat-design'
import { useChange } from '../api.ts'
import { logoOf } from '@elsmr/aplat-design/logos'
import { withStart } from '../words.ts'
import type { Answers, App } from '../words.ts'
import { SignIn } from './SignIn.tsx'

type Filled = { address?: string, key?: string, who?: string, title?: string }

export type Wanted = Pick<App, 'id' | 'name' | 'connect' | 'address' | 'key' | 'where'>
/** Only what this app needs. After a sign-in the app is there by itself. With `isAnother` it comes beside the one that is there, under a name of its own. */
export function Needs({ app, address: before, isAnother = false, onDone }: { app: Wanted, /** Where it is now. */ address?: string, isAnother?: boolean, onDone: () => void }) {
  const change = useChange()
  const [signIn, setSignIn] = useState<string>()
  const isCalendar = app.connect === 'calendar'
  const wantsSignIn = app.connect === 'sign-in'
  const wantsAddress = app.address.includes('{address}')
  const connect = async ({ address, key, who, title }: Filled) => {
    const answer = await change<Answers['POST connections']>('connections', {
      app: app.id, ...(isAnother && { another: true, ...(title && { title }) }), ...(isCalendar ? { fields: { calendars: { [who!.trim()]: address!.trim() } } } : { ...(wantsAddress && { address: withStart(address!) }), ...(key && { key }) }),
    })
    if ('signIn' in answer) setSignIn(answer.signIn)
    else onDone()
  }
  if (signIn) return <SignIn name={app.name} address={signIn} onDone={onDone} />
  return (
    <Form<Filled> submit={wantsSignIn ? 'Sign in' : 'Connect'} onSubmit={connect} values={before && wantsAddress ? { address: before } : {}} className="gap-3">
      {isAnother && <Field name="title" label="What you call it" placeholder={`${app.name} 2`} optional maxLength={40} />}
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
export function Connect({ app, isAnother = false, moves, onConnected }: { app: App, /** One of it is there already. */ isAnother?: boolean, moves?: string, onConnected?: () => void }) {
  const change = useChange()
  const [isAsked, ask] = useState(false)
  const isPlain = !isAnother && app.connect !== 'calendar' && app.connect !== 'sign-in' && !app.address.includes('{address}') && !app.key
  const action: Action = { label: isAnother ? 'Connect another' : app.connect === 'sign-in' ? 'Sign in' : 'Connect', ...(isPlain ? { done: `${app.name} is connected` } : {}), onClick: async () => { if (!isPlain) return ask(true); await change('connections', { app: app.id }); onConnected?.() } }
  return (
    <Row name={app.name} logo={logoOf(app.id)} what={app.what} moves={moves} action={action}>
      {isAsked && <div className="flex flex-col items-start gap-1 [&>form]:w-full"><Needs app={app} isAnother={isAnother} onDone={() => { ask(false); onConnected?.() }} /><Button label="Not now" intent="quiet" onClick={() => ask(false)} /></div>}
    </Row>
  )
}
