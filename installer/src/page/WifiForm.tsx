import { useState } from 'react'
import type { FormEvent } from 'react'
import { BareButton, Button } from '@elsmr/aplat-design'
import type { Network, Wifi } from '../install.ts'
import { WifiFields, wifiIn } from './WifiFields.tsx'

const OTHER = ''
const strengthOf = (dbm: number) => (dbm >= -60 ? 'Strong' : dbm >= -75 ? 'Good' : 'Weak')

type ChoiceProps = { value: string, label: string, note?: string, disabled?: boolean, chosen: string | null, onChoose: (value: string) => void }
const Choice = ({ value, label, note, disabled, chosen, onChoose }: ChoiceProps) => (
  <label className="flex min-h-12 cursor-pointer items-center gap-3 border-b px-3.5 py-2 last:border-b-0 has-checked:font-medium has-disabled:cursor-default has-disabled:text-muted-foreground">
    <input type="radio" name="network" required value={value} checked={chosen === value} disabled={disabled} onChange={() => onChoose(value)} className="size-4.5 shrink-0 accent-foreground" />
    <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
    {note && <span className="text-xs font-normal text-muted-foreground">{note}</span>}
  </label>
)

type Props = { networks: readonly Network[], typed?: Wifi, onJoin: (wifi: Wifi) => unknown, /** Missing when the screen cannot listen. */ onLook?: () => unknown }
/** The networks that the screen hears, or a name that someone types. */
export const WifiForm = ({ networks, typed, onJoin, onLook }: Props) => {
  const isHeard = networks.some(({ name }) => name === typed?.name)
  const [chosen, choose] = useState(isHeard ? typed!.name : typed || !networks.length ? OTHER : null)
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void onJoin(wifiIn(new FormData(event.currentTarget), chosen || undefined))
  }
  return (
    <form onSubmit={send} className="flex flex-col gap-4">
      {networks.length > 0 && (
        <fieldset aria-label="Wi-Fi" className="rounded-xl border bg-surface">
          {networks.map(({ name, dbm, canJoin }) => <Choice key={name} value={name} label={name} note={canJoin ? strengthOf(dbm) : 'Needs WPA2'} disabled={!canJoin} chosen={chosen} onChoose={choose} />)}
          <Choice value={OTHER} label="Another name" chosen={chosen} onChoose={choose} />
        </fieldset>
      )}
      <WifiFields hasName={chosen === OTHER} typed={isHeard && chosen === OTHER ? undefined : typed} />
      <div className="flex flex-wrap gap-2"><BareButton type="submit" intent="primary" label="Join" />{onLook && <Button intent="quiet" label="Look again" onClick={onLook} />}</div>
    </form>
  )
}
