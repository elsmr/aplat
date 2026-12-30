import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Page, RowsLoading, Screen, Section, State, Tag } from '@elsmr/aplat-design'
import { useParams } from 'wouter'
import { ask, useChange } from '../api.ts'
import { drawingOf, drawn, hardware, noScreen } from '../hardware.ts'
import { go } from '../moving.ts'
import { listOf, placeOf } from '../words.ts'
import type { Answers, Asked } from '../words.ts'

const two = 'grid items-start gap-x-14 gap-y-8.5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]'
const Loading = () => <div className={two}><div className="@container"><Screen screen={drawingOf(noScreen)} picture={undefined} alt="" within={['100cqw', '34rem']} /></div><RowsLoading /></div>
function Asks({ asked: { id, words, mark, isNew, isPart, from, left, seen, suggested, updates, source } }: { asked: Asked }) {
  const change = useChange()
  const device = hardware.find(({ model }) => model === seen[0]?.screen)
  const agree = async () => {
    const { dashboard } = await change<Answers['POST shared/id']>(`shared/${id}`, { ...(isNew && !isPart && { name: suggested }), mark })
    void go(`dashboards/${dashboard}`, true)
  }
  return (
    <div className={two}>
      {device && <div className="@container flex flex-col gap-3"><Screen screen={drawn(device, device.name, device)} picture={`data:image/png;base64,${seen[0].picture}`} alt="" within={['100cqw', '34rem']} /><Tag className="self-start">Demo</Tag></div>}
      <div className="flex flex-col gap-5">
        {from && <p>From <a href={source ?? from.address} target="_blank" rel="noreferrer" className="link">{placeOf(from).name}</a>{placeOf(from).rest}.{left.length > 0 && ` Not taken, because no page can have it: ${listOf(left)}.`}</p>}
        <Section title={isNew && !updates ? 'If you say yes' : 'It asks for more than before'}>
          <ul className="ml-5 list-disc space-y-1.5">{words.map((one) => <li key={one}>{one}</li>)}</ul>
          <p className="text-muted-foreground">If it ever wants more than this, you are asked again.</p>
          <div className="flex flex-wrap items-center gap-2"><Button label={!isNew ? 'Yes, it may' : updates ? 'Yes, update it' : 'Yes, install it'} intent="primary" onClick={agree} /><Button label="No" href={updates ? `dashboards/${updates}` : isNew ? 'dashboards' : `dashboards/${id}`} /></div>
        </Section>
      </div>
    </div>
  )
}

/** Agents and the log name these pages by their short address, and the menu marks a page by where it is. */
export function MovedPage() {
  const { id } = useParams<{ id?: string }>()
  useEffect(() => { void go(id ? `dashboards/shared/${id}` : 'dashboards/by/others', true) }, [id])
  return null
}

/** What something from someone else may do here. Only a person can say yes to it. */
export function AskedPage() {
  const { id } = useParams<{ id: string }>()
  const asked = useQuery({ queryKey: ['shared', id], queryFn: () => ask<Answers['GET shared/id']>(`shared/${id}`), retry: false, networkMode: 'always' })
  return (
    <Page title={asked.data?.name ?? 'Something from someone else'} isLoading={!asked.isFetched} body={asked.data?.about} back={{ label: 'Dashboards', href: 'dashboards' }}>
      <State query={asked} what="dashboard" like={<Loading />}>{(all) => <Asks key={all.mark} asked={all} />}</State>
    </Page>
  )
}
