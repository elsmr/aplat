import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Section, Status } from 'aplat-design'
import { ask, useChange, useNear } from '../api.ts'
import { deviceOf } from '../hardware.ts'
import type { Screen } from '../words.ts'

const Steps = ({ children }: { children: readonly React.ReactNode[] }) => (
  <ol className="flex max-w-[62ch] flex-col gap-2.5">{children.map((one, i) => <li key={i} className="flex gap-3"><span className="font-medium tabular-nums">{i + 1}</span><div className="min-w-0 flex-1">{one}</div></li>)}</ol>
)
const Address = ({ children }: { children: string }) => <b className="font-medium break-all select-all">{children}</b>

const isHere = ['127.0.0.1', 'localhost'].includes(location.hostname)
type Reach = { address: string | null, isProven: boolean, others: string[] }
/** Long enough to type a number. */
const PAUSE = 500
/** After something went wrong, like a server that was away. */
const AGAIN = 5000
/** Where the screen reaches Aplat. The server says what it knows, and what is wrong with what someone typed. */
const useReach = () => {
  const [typed, type] = useState<string>()
  const [asked, settle] = useState<string>()
  useEffect(() => { const timer = setTimeout(() => settle(typed), PAUSE); return () => clearTimeout(timer) }, [typed])
  const query = new URLSearchParams({ from: location.origin, ...(asked !== undefined && { address: asked }) })
  const { data, error } = useQuery({ queryKey: ['reach', asked], queryFn: () => ask<Reach>(`reach?${query}`), retry: false, refetchInterval: ({ state }) => (state.error ? AGAIN : false), networkMode: 'always' })
  const isSettled = typed === asked && Boolean(data ?? error)
  return { shown: typed ?? data?.address ?? '', type, address: isSettled && !error ? data?.address ?? null : null, isProven: data?.isProven ?? false, others: data?.others ?? [], isSettled, error }
}

/** Shows the address, so that someone can see and change it, and what follows only once there is one. */
function Reached({ name, children }: { name: string, children: (address: string | null) => React.ReactNode }) {
  const { shown, type, address, isProven, others, isSettled, error } = useReach()
  return (
    <>
      <div className="flex max-w-[62ch] flex-col gap-1">
        <label className="flex flex-col gap-1 self-start text-xs text-muted-foreground">{name} looks for Aplat at<input value={shown} onChange={(event) => type(event.target.value)} placeholder="192.168.0.5:4180" autoCapitalize="none" autoComplete="off" spellCheck={false} aria-invalid={Boolean(error)} className="h-(--control-h) w-58 rounded-lg border bg-surface px-3 text-base text-foreground outline-ring aria-invalid:border-danger" /></label>
        <Status tone={error ? 'danger' : 'neutral'}>{!isSettled ? 'Looking' : error ? error.message
          : !address ? 'Aplat does not know its own number in your home. It is that of the computer that it runs on, and your router shows it in its list of devices. The port is usually 4180.'
          : isProven ? undefined : `Aplat did not find itself at ${address}. Look whether the number and the port are right. If they are, go on.`}</Status>
        {others.length > 0 && <div className="flex flex-wrap items-center gap-x-5.5 text-sm"><span className="text-muted-foreground">It also answers at</span>{others.map((one) => <Button key={one} label={one} intent="quiet" onClick={() => type(one)} />)}</div>}
      </div>
      {children(address)}
    </>
  )
}

type Given = { id: string, key: string, version: string }
/** These cannot use a cable for this. An iPad says that it is a Mac. Whether this browser can use a cable only the page that installs can know: browsers hide that from a page without https. */
const isPhone = /Android|iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
/** The installer asks its opener once for what the screen has to know. The key goes only to that window and only to its exact origin. */
const answerOnce = (page: Window, origin: string, given: Given & { server: string }) => {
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
  if (isPhone) return <Alert title="Open Aplat on a computer for this" body={`${name} gets its software over a USB cable, and this device cannot do that. Use Chrome or Edge there.`} />
  if (error) return <Alert tone="danger" title={error.message} />
  if (!data) return null
  if (!data.installer) return <Alert title="The page that installs is not there yet" body="Build it with pnpm install, and then with bun run build in the folder “installer”. A public one comes later." />
  const { installer, given } = data
  // Else the key could go to whatever has that address on this computer.
  if (!isHere && installer.includes('.localhost')) return <Alert title="This works only on the computer that runs Aplat" body={`Open http://localhost:${new URL(installer).port} there, with the screen on its cable.`} />
  const open = (server: string | null) => {
    if (!server) throw new Error('There is no address for the screen yet. Look at what stands below it.')
    stop.current()
    const page = window.open(installer)
    if (!page) throw new Error('Your browser did not open the page. Allow this address to open windows, then try again.')
    stop.current = answerOnce(page, new URL(installer).origin, { ...given, server })
    setOpen(true)
  }
  return (
    <>
      <Steps>{[
        'Connect the screen to this computer with a USB cable, and switch it on.',
        <>Open the installer and follow it there. It puts Aplat on {name} in the place of the software that is on it now, and takes over the Wi-Fi if the screen knows one.</>,
        `Come back here. ${name} shows up by itself.`,
      ]}</Steps>
      <Reached name={name}>{(address) => <Button label={isOpen ? 'Open the installer again' : 'Open the installer'} intent="primary" onClick={() => open(address)} className="self-start" />}</Reached>
    </>
  )
}

function Trmnl({ screen }: { screen: Screen }) {
  const change = useChange()
  const near = useNear().data
  return (
    <Reached name={screen.name}>{(address) => <>
      <Steps>{[
        'Let the TRMNL ask for its Wi-Fi, as when it was new. It opens a Wi-Fi of its own. Connect your phone to that.',
        <>Choose your Wi-Fi there, and as its server enter <Address>{`http://${address ?? '…'}`}</Address></>,
        'It asks here for its key. Say then that it is yours.',
      ]}</Steps>
      {near?.strangers.map((mac) => (
        <Alert key={mac} title={`A TRMNL asks to come in: ${mac}`} body="Compare it with the number on its back, when there are more in your house." action={{ label: 'This is mine', done: 'It gets its key when it asks again, in a few minutes or when you press its button', onClick: () => change(`screens/${screen.id}`, { mac }) }} />
      ))}
    </>}</Reached>
  )
}

/** The short address works for ten minutes after someone last looked at it here. */
const RENEW = 4 * 60_000
function ByAddress({ screen: { id, name }, isBrowser }: { screen: Screen, isBrowser: boolean }) {
  const { data } = useQuery({ queryKey: ['invite', id], queryFn: () => ask<{ path: string }>(`screens/${id}/invite`, {}), refetchInterval: RENEW, networkMode: 'always' })
  if (!data) return null
  const shown = (short: string) => (
    <>
      {isBrowser
        ? <><p>Open this address in the browser of the screen:</p><p className="font-heading text-2xl break-all select-all">{short}</p><p className="max-w-[62ch] text-muted-foreground">It works while this page is open. After that the screen gets a new picture every 15 minutes by itself, as long as its browser stays open.</p></>
        : <><p className="max-w-[62ch]">Let its own software load the picture from this address, again and again. The first answer leads to the address that stays:</p><p className="font-heading text-2xl break-all select-all">{short}</p></>}
    </>
  )
  return <Reached name={name}>{(address) => address && shown(address + data.path)}</Reached>
}

/** What someone has to do before a new screen shows anything. */
export function FirstStep({ screen }: { screen: Screen }) {
  const { joins } = deviceOf(screen)
  return (
    <Section title={`Connect ${screen.name}`}>
      {joins === 'cable' ? <ByCable screen={screen} /> : joins === 'trmnl' ? <Trmnl screen={screen} /> : <ByAddress screen={screen} isBrowser={joins === 'browser'} />}
      <Status>{`Waiting for ${screen.name}`}</Status>
    </Section>
  )
}
