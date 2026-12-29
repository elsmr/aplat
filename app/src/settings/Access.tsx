import { useQuery } from '@tanstack/react-query'
import { Button, Icon, List, Row, Section, State } from 'aplat-design'
import { ask } from '../api.ts'
import { kept, Lost } from '../parts/Lost.tsx'
import { when } from '../words.ts'
import type { Answers } from '../words.ts'

type Device = Answers['GET devices'][number]
const KINDS = { agent: 'Agent, since', computer: 'Computer with aplat, since', browser: 'Since' }
const iconOf = ({ kind, name }: Device) => (kind === 'agent' ? 'agent' : kind === 'computer' ? 'terminal' : /iPhone|iPad|Android/.test(name) ? 'phone' : 'screen')
const lossOf = ({ kind, isThis }: Device) => (isThis ? 'You use this browser now. It goes out at once, and needs a new code to come in again.'
  : kind !== 'browser' ? 'Its key stops working at once.' : 'It goes out at once, and needs a new code to come in again.')

const OFTEN = 3000
/** Computers that ask to come in with `aplat login`. The letters stand in the terminal too, so that nobody says yes to another one: the name is what that computer says of itself. */
function Wishes({ onYes }: { onYes: () => unknown }) {
  const wishes = useQuery({ queryKey: ['wishes'], queryFn: () => ask<Answers['GET wishes']>('wishes'), networkMode: 'always', refetchInterval: OFTEN })
  if (!wishes.data?.length) return null
  const answer = (id: string, isYes: boolean) => ask(`wishes/${id}`, {}, isYes ? 'POST' : 'DELETE').finally(() => wishes.refetch())
  return (
    <ul aria-label="Asks to come in" className="flex flex-col gap-3">{wishes.data.map(({ id, name, sign }) => (
      <li key={id} className="flex flex-col gap-3 rounded-xl border border-input bg-surface p-4.5">
        <div className="flex flex-col gap-0.5"><h3 className="font-heading text-lg">The terminal shows {sign}</h3><p className="wrap-anywhere">A computer asks to come in. It calls itself “{name}”.</p></div>
        <p className="text-xs text-muted-foreground">It can use your connections for dashboards that somebody makes on it, and put dashboards here, that wait once for your yes. Never locks or alarms.</p>
        <div className="flex gap-2"><Button label="Yes" name={name} intent="primary" done={`${name} is in`} onClick={() => answer(id, true).then(onYes)} /><Button label="No" name={name} onClick={() => answer(id, false)} /></div>
      </li>
    ))}</ul>
  )
}

/** Browsers and agents of other computers. Those on the computer of Aplat need nothing. */
export function Access() {
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => ask<Answers['GET devices']>('devices'), networkMode: 'always', refetchOnWindowFocus: true })
  const remove = async ({ id, isThis }: Device) => {
    await ask(`devices/${id}`, {}, 'DELETE')
    if (isThis) location.assign('./')
    else await devices.refetch()
  }
  return (
    <Section title="Access">
      <Lost queries={[devices]} />
      <Wishes onYes={() => devices.refetch()} />
      <State query={kept(devices)} what="browsers and agents" empty={{ title: 'Nobody yet', body: 'A browser is here once it typed the code, and an agent once it has a key.' }}>
        {(all) => (
          <List>{all.map((one) => (
            <Row key={one.id} before={<Icon name={iconOf(one)} />} title={one.name} note={one.isThis ? 'This browser' : `${KINDS[one.kind]} ${when(one.since)}`}>
              <Button label="Remove" icon="takeOff" iconOnly name={one.name} intent="quiet" confirm={lossOf(one)} onClick={() => remove(one)} />
            </Row>
          ))}</List>
        )}
      </State>
    </Section>
  )
}
