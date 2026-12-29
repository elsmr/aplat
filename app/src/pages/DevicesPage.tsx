import { useQuery } from '@tanstack/react-query'
import { Button, Page, State } from 'aplat-design'
import { ask } from '../api.ts'
import { kept, Lost } from '../parts/Lost.tsx'
import { when } from '../words.ts'
import type { Answers } from '../words.ts'

type Device = Answers['GET devices'][number]
const kindOf = ({ kind, isThis }: Device) => (isThis ? 'This browser' : kind === 'agent' ? 'An agent' : 'A browser')
const lossOf = ({ kind, isThis }: Device) => (isThis ? 'You use this browser now. It goes out at once, and needs a new code to come in again.'
  : kind === 'agent' ? 'Its key stops working at once.' : 'It goes out at once, and needs a new code to come in again.')

/** Browsers and agents of other computers. Those on the computer of Aplat need nothing. */
export function DevicesPage() {
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => ask<Answers['GET devices']>('devices'), networkMode: 'always', refetchOnWindowFocus: true })
  const remove = async ({ id, isThis }: Device) => {
    await ask(`devices/${id}`, {}, 'DELETE')
    if (isThis) location.assign('/')
    else await devices.refetch()
  }
  return (
    <Page title="Who has access" body="Everyone here can open this Aplat. Remove anyone you don't know." className="md:pt-4.5 [&>*]:max-w-3xl">
      <Lost queries={[devices]} />
      <State query={kept(devices)} what="browsers and agents" empty={{ title: 'Nobody yet', body: 'A browser is here once it typed the code, and an agent once it has a key.' }}>
        {(all) => (
          <ul>{all.map((one) => (
            <li key={one.id} className="flex items-center gap-4 border-b py-2.5">
              <div className="min-w-0 flex-1 leading-snug"><p className="font-medium wrap-anywhere">{one.name}</p><p className="text-[0.94em] text-muted-foreground">{kindOf(one)}, since {when(one.since)}</p></div>
              <Button label="Remove" name={one.name} intent="quiet" confirm={lossOf(one)} onClick={() => remove(one)} />
            </li>
          ))}</ul>
        )}
      </State>
    </Page>
  )
}
