import type { Wifi } from '../install.ts'

const label = 'flex flex-col gap-1 text-xs text-muted-foreground'
const box = 'h-(--control-h) w-full rounded-lg border border-input bg-surface px-2.5 text-base text-foreground'

/** The name of a network, if nobody chose one already, and its password. The browser says what cannot be right. */
export const WifiFields = ({ hasName, typed }: { hasName: boolean, typed?: Wifi }) => (
  <>
    {hasName && <label className={label}>Name of the Wi-Fi<input name="name" required maxLength={32} defaultValue={typed?.name} autoComplete="off" autoCapitalize="none" spellCheck={false} className={box} /></label>}
    <label className={label}>Password<input name="password" type="password" required minLength={8} maxLength={63} defaultValue={typed?.password} autoComplete="off" className={box} /></label>
  </>
)
/** What someone filled in. */
export const wifiIn = (filled: FormData, name = `${filled.get('name')}`): Wifi => ({ name, password: `${filled.get('password')}` })
