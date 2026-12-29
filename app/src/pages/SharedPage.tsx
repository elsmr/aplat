import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Field, Form, Page, Screen, Section, State } from 'aplat-design'
import { useParams } from 'wouter'
import { ask, useChange, useDashboards } from '../api.ts'
import { drawn, hardware } from '../hardware.ts'
import { go } from '../moving.ts'
import { listOf, placeOf } from '../words.ts'
import type { Origin } from '../words.ts'

type Asked = { id: string, name: string, about: string, words: string[], mark: string, isNew: boolean, isPart: boolean, from: Origin | null, left: string[], seen: { screen: string, picture: string }[] }
type Several = { address: string, folders: string[] }
const calm = 'gap-8 md:pt-4.5 [&>*]:max-w-3xl'
const idFrom = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').slice(0, 28).replace(/^-|-$/g, '') || 'shared'

/** Where someone pastes the address of a repository. Nothing is saved by that, and no app is asked. */
export function SharedPage() {
  const change = useChange()
  const [several, setSeveral] = useState<Several>()
  const open = async (address: string, folder?: string) => {
    const found = await change<{ id: string } | Several>('shared', { address, folder })
    if ('folders' in found) return setSeveral(found)
    await go(`/dashboards/shared/${found.id}`)
  }
  return (
    <Page title="From someone else" body="Paste the address of a public repository with a dashboard in it, at GitHub or anywhere else. You see it with made-up data first, and nothing at home is asked." back={{ label: 'Dashboards', href: '/dashboards' }} className={calm}>
      <Form<{ address: string }> values={{}} submit="Look at it" onSubmit={({ address }) => { setSeveral(undefined); return open(address) }}><Field name="address" label="Its address" hint="Such as https://github.com/ada/walls, or that of a folder in it" maxLength={500} /></Form>
      {several && <Section title="There are several in it"><ul className="flex flex-col gap-2">{several.folders.map((folder) => <li key={folder}><Button label={folder || 'The one at the start'} onClick={() => open(several.address, folder)} /></li>)}</ul></Section>}
    </Page>
  )
}

function Asks({ asked: { id, words, mark, isNew, isPart, from, left, seen, name } }: { asked: Asked }) {
  const change = useChange()
  const taken = useDashboards().data?.map((one) => one.id) ?? []
  const start = idFrom(name)
  const free = [start, ...taken.map((_, i) => `${start}-${i + 2}`)].find((one) => !taken.includes(one))
  const device = hardware.find(({ model }) => model === seen[0]?.screen)
  const agree = async () => {
    const { dashboard } = await change<{ dashboard: string }>(`shared/${id}`, { ...(isNew && !isPart && { name: free }), mark })
    go(`/dashboards/${dashboard}`, true)
  }
  return (
    <>
      {device && <div className="@container"><Screen screen={drawn(device, device.name, device)} picture={`data:image/png;base64,${seen[0].picture}`} alt="" within={['100cqw', '50svh']} /><p className="mt-2 text-muted-foreground">With made-up data</p></div>}
      {from && <p>From <a href={from.address} target="_blank" rel="noreferrer" className="link">{placeOf(from).name}</a>{placeOf(from).rest}. It stays like that until you take it again.{left.length > 0 && ` Not taken, because no page can have it: ${listOf(left)}.`}</p>}
      <Section title={isNew ? 'If you say yes' : 'It asks for more than before'}>
        <ul className="ml-5 max-w-[62ch] list-disc space-y-1.5">{words.map((one) => <li key={one}>{one}</li>)}</ul>
        <p className="text-muted-foreground">If it ever wants more than this, you are asked again.</p>
        <div className="flex flex-wrap items-center gap-x-5.5 gap-y-3"><Button label={isNew ? 'Yes, take it' : 'Yes, it may'} intent="primary" onClick={agree} /><Button label="No" href="/dashboards" /></div>
        <p className="text-muted-foreground">{isNew ? 'If not, nothing is saved.' : 'If not, it goes on without that.'}</p>
      </Section>
    </>
  )
}

/** Agents and the log name these pages by their short address, and the menu marks a page by where it is. */
export function MovedPage() {
  const { id } = useParams<{ id?: string }>()
  useEffect(() => { void go(id ? `/dashboards/shared/${id}` : '/dashboards/by/others', true) }, [id])
  return null
}

/** What something from someone else may do here. Only a person can say yes to it. */
export function AskedPage() {
  const { id } = useParams<{ id: string }>()
  const asked = useQuery({ queryKey: ['shared', id], queryFn: () => ask<Asked>(`shared/${id}`), retry: false, networkMode: 'always' })
  return (
    <Page title={asked.data?.name ?? 'Something from someone else'} body={asked.data?.about} back={{ label: 'Dashboards', href: '/dashboards' }} className={calm}>
      <State query={asked} what="dashboard">{(all) => <Asks key={all.mark} asked={all} />}</State>
    </Page>
  )
}
