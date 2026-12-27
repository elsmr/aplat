import { Button } from 'aplat-design'
import { useState } from 'react'
import { useChange, useOffers } from '../api.ts'
import type { Dashboard, Need } from '../words.ts'

const RIGHTS: Record<string, string> = { switch: 'switch it', dim: 'dim it', start: 'start it', tick: 'tick things off', recipe: 'show recipes' }
const nameOf = (name: string) => name.replace(/[.-]/g, ' ').replace(/^./, (first) => first.toUpperCase())

function One({ dashboard, need, offers }: { dashboard: string, need: Need, offers: readonly { id: string, from: string, label: string }[] }) {
  const change = useChange()
  const [chosen, choose] = useState('')
  const offer = offers.find(({ from, id }) => `${from} ${id}` === chosen)
  const does = need.can.map((right) => RIGHTS[right] ?? right).join(' and ')
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b py-2">
      <span className="min-w-0 flex-1 font-medium">{nameOf(need.name)}{does && <span className="block text-[0.94em] font-normal text-muted-foreground">It may {does}</span>}</span>
      {offers.length ? (
        <>
          <select aria-label={`What ${nameOf(need.name)} is at home`} value={chosen} onChange={({ target }) => choose(target.value)} className="h-(--control-h) max-w-52 rounded-lg border bg-surface px-2">
            <option value="">Choose</option>
            {offers.map(({ id, from, label }) => <option key={`${from} ${id}`} value={`${from} ${id}`}>{label}</option>)}
          </select>
          {offer && <Button label="Use it" onClick={() => change(`dashboards/${dashboard}/need`, { need: need.name, from: offer.from, thing: offer.id })} />}
        </>
      ) : <span className="text-muted-foreground">Nothing at home fits yet</span>}
    </li>
  )
}

/** What a dashboard asks for by a name of its own, and what it may do with messages. Only what still waits. */
export function Waits({ dashboard: { id, needs, messages } }: { dashboard: Dashboard }) {
  const change = useChange()
  const waiting = needs.filter(({ problem }) => problem)
  const offers = useOffers(id, waiting.length > 0).data
  if (!waiting.length && !messages.problem) return null
  return (
    <div className="w-full">
      {waiting.length > 0 && <><p>It waits for you to say what these are at home:</p><ul className="mt-1 max-h-72 overflow-y-auto">{waiting.map((need) => <One key={need.name} dashboard={id} need={need} offers={offers?.[need.name] ?? []} />)}</ul></>}
      {messages.problem && <div className="mt-2 flex flex-wrap items-center gap-4"><p>It wants to show the messages of its screen.</p><Button label="Allow it" onClick={() => change(`dashboards/${id}/messages`, { can: messages.can })} /></div>}
    </div>
  )
}
