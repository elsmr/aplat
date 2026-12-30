import { useState } from 'react'
import { Button, Field, Form, notify } from '@elsmr/aplat-design'
import { useChange } from '../api.ts'
import type { Answers } from '../words.ts'

/** An app sends the browser back to the computer that it runs on. Only on the computer of Aplat is there something at that address. */
const isHere = ['127.0.0.1', 'localhost'].includes(location.hostname)

/** Someone signs in to an app in another tab. `address` is where, good for one time and ten minutes. */
export function SignIn({ name, address, onDone }: { name: string, address: string, onDone: () => void }) {
  const change = useChange()
  const [isOpened, setOpened] = useState(false)
  const open = () => { window.open(address, '_blank', 'noopener'); setOpened(true) }
  const button = <Button label={isOpened ? 'Open it again' : `Sign in to ${name}`} intent={isOpened && !isHere ? 'secondary' : 'primary'} onClick={open} />
  if (isHere || !isOpened) return <div className="flex flex-col items-start gap-2"><p className="text-muted-foreground">{name} asks in a new tab whether Aplat may use it. Come back here afterwards.</p>{button}</div>
  const paste = async ({ back }: { back: string }) => {
    const { title } = await change<Answers['POST signed-in']>('signed-in', { signIn: address, address: back })
    void notify(`${title} is connected`)
    onDone()
  }
  return (
    <div className="flex w-full flex-col items-start gap-3">
      <p className="max-w-prose">Did you allow it? Then that tab now shows a page that does not open. That is how it should be. Copy its whole address, from the bar at the top, and paste it here.</p>
      <Form<{ back: string }> submit="Connect" onSubmit={paste} className="gap-3"><Field name="back" label="Address of that page" hint="It starts with http://127.0.0.1" maxLength={9000} /></Form>
      {button}
    </div>
  )
}
