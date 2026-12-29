import { useState } from 'react'
import { Ask, Button, Field, Form, notify, Page, ready, Section, State } from 'aplat-design'
import { useCatalog, useChange, useConnections, useDashboards } from '../api.ts'
import { Connect, Connected } from '../parts/Connect.tsx'
import { Help } from '../parts/Help.tsx'
import { kept, Lost } from '../parts/Lost.tsx'
import { SignIn } from '../parts/SignIn.tsx'
import { isAddress, withStart } from '../words.ts'
import type { Answers, App } from '../words.ts'

const FEW = 6
const rows = 'grid [&>li>div:only-child]:h-full gap-x-11 gap-y-1 sm:grid-cols-2 lg:grid-cols-3'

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

/** Where dashboards get their data. */
export function DataPage() {
  const [text, setText] = useState('')
  const [catalog, connections, dashboards] = [useCatalog(), useConnections(), useDashboards()]
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const others = catalog.data?.filter(({ id }) => !connections.data?.some((one) => one.id === id)) ?? []
  const found = others.filter(({ id, name, what }) => words.every((word) => `${id} ${name} ${what}`.toLowerCase().includes(word)))
  const usedBy = (id: string) => dashboards.data?.filter(({ uses }) => id in uses).map(({ name }) => name) ?? []
  const list = (apps: readonly App[]) => <ul className={rows}>{apps.map((app) => <li key={app.id}><Connect app={app} moves={`app-${app.id}`} onConnected={() => setText('')} /></li>)}</ul>
  return (
    <Page title="Data" className="gap-4 md:pt-4.5 md:pb-7">
      <Lost queries={[connections]} />
      <Ask label="Search apps, or paste an API or MCP address" value={text} onChange={setText} />
      <div className="flex flex-col gap-10 md:gap-13">
        {isAddress(text) ? <ByAddress key={text} text={text} onDone={() => setText('')} />
          : words.length ? <State query={ready(found)} what="apps" empty={{ title: 'Not in the catalog', body: 'If it has an API or an MCP server, paste its address.' }}>{list}</State>
          : <Section title="Popular" className="mt-6 md:mt-9"><State query={kept(catalog)} what="apps">{() => list(others.filter((one) => one.isPopular).slice(0, FEW))}</State></Section>}
        <Section title="Connected">
          <State query={kept(connections)} what="apps" empty={{ title: 'Nothing yet', body: 'Time, date and your own pictures work without anything.' }}>
            {(all) => <ul className={rows}>{all.map((one) => <li key={one.name}><Connected connection={one} app={catalog.data?.find(({ id }) => id === one.id)} usedBy={usedBy(one.id)} moves={`app-${one.id}`} /></li>)}</ul>}
          </State>
          {connections.data?.some(({ state }) => state === 'away') && <Help />}
        </Section>
        <Button label="A copy of everything" href="/aplat" />
        <p className="text-sm text-muted-foreground">Speaking instead of typing works with <a href="https://huggingface.co/moondream/parakeet-ultra" target="_blank" rel="noreferrer" className="link">Parakeet Ultra</a> by Moondream and NVIDIA, in the form that Olicorne gave it, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer" className="link">CC BY 4.0</a>.</p>
      </div>
    </Page>
  )
}
