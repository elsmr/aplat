import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { BareButton, Dropdown, Facts, Icon, Tag } from '@elsmr/aplat-design'
import { isNewer, nameOf } from './view.ts'
import { WifiFields, wifiIn } from './WifiFields.tsx'
import type { WifiChoice } from './useInstaller.ts'

export const aplatAt = (server: string) => ({ label: 'Aplat', icon: <Icon name="server" />, value: server })
const Version = ({ version, newest }: { version: string, newest?: string | null }) => {
  const isOld = isNewer(newest, version)
  return <span className="flex flex-wrap items-center gap-x-3 gap-y-1">{nameOf(version)}{isOld !== null && <Tag look={isOld ? 'ink' : 'plain'}>{isOld ? 'Update available' : 'Up to date'}</Tag>}</span>
}

const [KEEP, LIST, TYPE] = ['keep', 'list', 'type']
type Props = {
  server: string
  version?: string | null
  newest?: string | null
  /** What to call the Wi-Fi that the screen has. Null when it has none. */
  wifi: string | null
  /** When the screen can say what it hears, if that is not now. */
  listHint?: string
  /** The first is the main one. */
  actions: readonly { label: string, onGo: (wifi: WifiChoice) => unknown }[]
  children?: ReactNode
}
/** What the screen has and gets, before anything is written to it. */
export const Setup = ({ server, version, newest, wifi, listHint, actions, children }: Props) => {
  const [source, setSource] = useState(wifi === null ? LIST : KEEP)
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const filled = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter)
    void actions[Number(filled.get('action'))].onGo(source === TYPE ? wifiIn(filled) : source === LIST ? null : undefined)
  }
  const options = [...(wifi === null ? [] : [{ value: KEEP, label: wifi }]), { value: LIST, label: 'Choose from a list', hint: listHint }, { value: TYPE, label: 'Enter another' }]
  return (
    <form onSubmit={send} className="flex flex-col gap-6">
      <Facts className="border-t" items={[
        ...(version ? [{ label: 'Version', icon: <Icon name="version" />, value: <Version version={version} newest={newest} /> }] : []),
        { label: 'Wi-Fi', icon: <Icon name="wifi" />, value: <Dropdown label="Wi-Fi" options={options} value={source} onChange={setSource} className="*:min-w-52" /> },
        aplatAt(server),
      ]} />
      {source === TYPE && <WifiFields hasName />}
      <div className="flex flex-wrap gap-2">{actions.map(({ label }, i) => <BareButton key={label} type="submit" name="action" value={i} intent={i ? 'quiet' : 'primary'} label={label} />)}</div>
      {children}
    </form>
  )
}
