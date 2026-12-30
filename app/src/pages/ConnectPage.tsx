import { useState } from 'react'
import { Bone, Field, Form, notify, Page, ready, Search, State } from '@elsmr/aplat-design'
import { useCatalog, useChange, useConnections } from '../api.ts'
import { go } from '../moving.ts'
import { Connect } from '../parts/Connect.tsx'
import { kept } from '../parts/Lost.tsx'
import { SignIn } from '../parts/SignIn.tsx'
import { isAddress, withStart } from '../words.ts'
import type { Answers, App } from '../words.ts'

/** For anything that is not in the catalog. Most say by themselves what they are, some want a key first. */
function ByAddress({ text, onDone }: { text: string, onDone: () => void }) {
  const change = useChange()
  const [signIn, setSignIn] = useState<string>()
  const [needsKey, setNeedsKey] = useState(false)
  const connect = async ({ key }: { key?: string }) => {
    const found = await change<Answers['POST connections']>('connections', { address: withStart(text), ...(key && { key }) }).catch((error: Error) => {
      if (!key && /key/i.test(error.message)) setNeedsKey(true)
      throw error
    })
    if ('signIn' in found) return setSignIn(found.signIn)
    void notify(`${found.title} is connected`)
    onDone()
  }
  if (signIn) return <SignIn name={new URL(withStart(text)).host} address={signIn} onDone={onDone} />
  return (
    <Form<{ key?: string }> submit="Connect" onSubmit={connect} className="max-w-lg">
      <p className="text-muted-foreground">Aplat looks at {withStart(text)} and finds out what it offers.</p>
      {needsKey && <Field name="key" label="Its key" type="password" maxLength={4000} />}
    </Form>
  )
}

const columns = 'grid gap-x-11 gap-y-1 sm:grid-cols-2 lg:grid-cols-3'
const Loading = () => <ul className={columns}>{Array.from({ length: 12 }, (_, i) => <li key={i} className="flex min-h-18 items-center gap-4 border-b py-3"><Bone className="size-8" /><span className="flex flex-1 flex-col gap-2"><Bone className="h-4 w-24" /><Bone className="h-3 w-36" /></span><Bone className="h-(--control-h) w-24" /></li>)}</ul>

/** All apps that Aplat knows, the ones that most people have first, and a way for those that it does not. */
export function ConnectPage() {
  const [text, setText] = useState('')
  const [catalog, connections] = [useCatalog(), useConnections()]
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const done = () => { void go('data') }
  const has = ({ id }: App) => connections.data?.some((one) => one.id === id)
  const list = (apps: readonly App[]) => <ul className={`${columns} [&>li>div:only-child]:h-full`}>{apps.map((app) => <li key={app.id}><Connect app={app} isAnother={has(app) ?? false} moves={`app-${app.id}`} onConnected={done} /></li>)}</ul>
  return (
    <Page title="Connect an app" back={{ label: 'Data', href: 'data' }} className="gap-5">
      <Search label="Search apps, or paste an API or MCP address" value={text} onChange={setText} className="max-w-170" />
      {isAddress(text) ? <ByAddress key={text} text={text} onDone={done} /> : (
        <State query={{ ...kept(catalog), data: !connections.isFetched ? undefined : catalog.data }} what="apps" like={<Loading />}>
          {(all) => {
            const found = all.filter(({ id, name, what }) => words.every((word) => `${id} ${name} ${what}`.toLowerCase().includes(word)))
            return <State query={ready(found.toSorted((a, b) => Number(b.isPopular) - Number(a.isPopular)))} what="apps" empty={{ title: 'Not in the catalog', body: 'If it has an API or an MCP server, paste its address.' }}>{list}</State>
          }}
        </State>
      )}
    </Page>
  )
}
