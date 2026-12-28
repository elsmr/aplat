import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Section, Status } from 'aplat-design'
import { ask, useChange, useNear } from '../api.ts'
import { pathOf, triedOf } from '../hardware.ts'
import type { Screen } from '../words.ts'

const Steps = ({ children }: { children: readonly React.ReactNode[] }) => (
  <ol className="flex max-w-[62ch] flex-col gap-2.5">{children.map((one, i) => <li key={i} className="flex gap-3"><span className="font-medium tabular-nums">{i + 1}</span><div className="min-w-0 flex-1">{one}</div></li>)}</ol>
)
const Address = ({ children }: { children: string }) => <b className="font-medium break-all select-all">{children}</b>

/** Where screens reach Aplat: as this browser does, unless it is on the same computer. */
const useAddress = () => {
  const near = useNear().data?.address
  const isHere = ['127.0.0.1', 'localhost'].includes(location.hostname)
  return { address: isHere ? near : location.host, isHere }
}

type Given = { server: string, id: string, key: string, version: string }
/** The installer asks its opener once for what the screen has to know. The key goes only to that window and only to its exact origin. */
const answerOnce = (page: Window, origin: string, given: Given) => {
  const hear = (event: MessageEvent) => {
    if (event.source !== page || event.origin !== origin || event.data?.aplat !== 'installer') return
    stop()
    page.postMessage({ aplat: 'screen', ...given }, origin)
  }
  const stop = () => removeEventListener('message', hear)
  addEventListener('message', hear)
  return stop
}

function ByCable({ screen: { id, name } }: { screen: Screen }) {
  const { data, error } = useQuery({ queryKey: ['installer', id], queryFn: () => ask<{ installer: string | null, given: Given }>(`screens/${id}/installer`, {}), networkMode: 'always', gcTime: 0 })
  const stop = useRef(() => {})
  const [isOpen, setOpen] = useState(false)
  useEffect(() => () => stop.current(), [])
  const { address, isHere } = useAddress()
  const [server, setServer] = useState<string>()
  const reached = server ?? address ?? ''
  const canCable = 'serial' in navigator || 'usb' in navigator
  if (error) return <Alert tone="danger" title={error.message} />
  if (!data) return null
  if (!data.installer) return <Alert title="The page that installs is not there yet" body="Build it with pnpm install, and then with bun run build in the folder “installer”. A public one comes later." />
  const { installer, given } = data
  const open = () => {
    stop.current()
    const page = window.open(installer)
    if (!page) throw new Error('Your browser did not open the page. Allow this address to open windows, then try again.')
    stop.current = answerOnce(page, new URL(installer).origin, { ...given, server: reached.trim().replace(/^https?:\/\//, '') })
    setOpen(true)
  }
  return (
    <>
      <Steps>{[
        'Connect the screen to this computer with a USB cable, and switch it on.',
        <>Open the installer and follow it there. It puts Aplat on {name} in the place of the software that is on it now, and takes over the Wi-Fi if the screen knows one.</>,
        `Come back here. ${name} shows up by itself.`,
      ]}</Steps>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">{name} looks for Aplat at<input value={reached} onChange={(event) => setServer(event.target.value)} className="h-(--control-h) w-58 rounded-lg border bg-surface px-3 text-base text-foreground outline-ring" /></label>
      {!canCable && <Alert title="This browser cannot use a USB cable" body="Open this page in Chrome or Edge." />}
      {!isHere && installer.includes('.localhost') && <Alert title="This works only on the computer that runs Aplat" body="Open this page there, with the screen on its cable." />}
      <Button label={isOpen ? 'Open the installer again' : 'Open the installer'} intent="primary" onClick={open} className="self-start" />
    </>
  )
}

function Trmnl({ screen }: { screen: Screen }) {
  const change = useChange()
  const near = useNear().data
  const { address } = useAddress()
  return (
    <>
      <Steps>{[
        'Let the TRMNL ask for its Wi-Fi, as when it was new. It opens a Wi-Fi of its own. Connect your phone to that.',
        <>Choose your Wi-Fi there, and as its server enter <Address>{`http://${address ?? '…'}`}</Address></>,
        'It asks here for its key. Say then that it is yours.',
      ]}</Steps>
      {near?.strangers.map((mac) => (
        <Alert key={mac} title={`A TRMNL asks to come in: ${mac}`} body="Compare it with the number on its back, when there are more in your house." action={{ label: 'This is mine', done: 'It gets its key when it asks again, in a few minutes or when you press its button', onClick: () => change(`screens/${screen.id}`, { mac }) }} />
      ))}
    </>
  )
}

/** The short address works for ten minutes after someone last looked at it here. */
const RENEW = 4 * 60_000
function ByAddress({ screen: { id }, isBrowser }: { screen: Screen, isBrowser: boolean }) {
  const { data } = useQuery({ queryKey: ['invite', id], queryFn: () => ask<{ path: string }>(`screens/${id}/invite`, {}), refetchInterval: RENEW, networkMode: 'always' })
  const { address } = useAddress()
  if (!data || !address) return null
  const short = address + data.path
  return (
    <>
      {isBrowser
        ? <><p>Open this address in the browser of the screen:</p><p className="font-heading text-2xl break-all select-all">{short}</p><p className="max-w-[62ch] text-muted-foreground">It works while this page is open. After that the screen gets a new picture every 15 minutes by itself, as long as its browser stays open.</p></>
        : <><p className="max-w-[62ch]">Let its own software load the picture from this address, again and again. The first answer leads to the address that stays:</p><p className="font-heading text-2xl break-all select-all">{short}</p></>}
    </>
  )
}

/** What someone has to do before a new screen shows anything. */
export function FirstStep({ screen }: { screen: Screen }) {
  const path = pathOf(screen)
  return (
    <Section title={`Connect ${screen.name}`}>
      {path === 'cable' ? <ByCable screen={screen} /> : path === 'trmnl' ? <Trmnl screen={screen} /> : <ByAddress screen={screen} isBrowser={path === 'browser'} />}
      {triedOf(path) && <p className="max-w-[62ch] text-muted-foreground">{triedOf(path)}</p>}
      <Status>{`Waiting for ${screen.name}`}</Status>
    </Section>
  )
}
