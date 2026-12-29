import { useQuery } from '@tanstack/react-query'
import { Button, Icon, List, Row, Section, State } from 'aplat-design'
import { ask } from '../api.ts'
import { kept, Lost } from '../parts/Lost.tsx'
import { when } from '../words.ts'
import type { Answers } from '../words.ts'

type Device = Answers['GET devices'][number]
const iconOf = ({ kind, name }: Device) => (kind === 'agent' ? 'agent' : /iPhone|iPad|Android/.test(name) ? 'phone' : 'screen')
const lossOf = ({ kind, isThis }: Device) => (isThis ? 'You use this browser now. It goes out at once, and needs a new code to come in again.'
  : kind === 'agent' ? 'Its key stops working at once.' : 'It goes out at once, and needs a new code to come in again.')

/** Browsers and agents of other computers. Those on the computer of Aplat need nothing. */
export function Access() {
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => ask<Answers['GET devices']>('devices'), networkMode: 'always', refetchOnWindowFocus: true })
  const remove = async ({ id, isThis }: Device) => {
    await ask(`devices/${id}`, {}, 'DELETE')
    if (isThis) location.assign('/')
    else await devices.refetch()
  }
  return (
    <Section title="Access">
      <Lost queries={[devices]} />
      <State query={kept(devices)} what="browsers and agents" empty={{ title: 'Nobody yet', body: 'A browser is here once it typed the code, and an agent once it has a key.' }}>
        {(all) => (
          <List>{all.map((one) => (
            <Row key={one.id} before={<Icon name={iconOf(one)} />} title={one.name} note={one.isThis ? 'This browser' : `${one.kind === 'agent' ? 'Agent, since' : 'Since'} ${when(one.since)}`}>
              <Button label="Remove" icon="takeOff" iconOnly name={one.name} intent="quiet" confirm={lossOf(one)} onClick={() => remove(one)} />
            </Row>
          ))}</List>
        )}
      </State>
    </Section>
  )
}
