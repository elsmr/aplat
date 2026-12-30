import { useEffect, useState } from 'react'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { Alert, Bone, Button, Status, Steps } from '@elsmr/aplat-design'
import { ask, useChange, useNear } from '../api.ts'
import { deviceOf } from '../hardware.ts'
import type { Answers, Screen } from '../words.ts'

const isHere = ['127.0.0.1', 'localhost'].includes(location.hostname)
/** Long enough to type a number. */
const PAUSE = 500
/** After something went wrong, like a server that was away. */
const AGAIN = 5000
export const reachAt = (address?: string) => queryOptions({
  queryKey: ['reach', address], queryFn: () => ask<Answers['GET reach']>(`reach?${new URLSearchParams({ from: location.origin, ...(address !== undefined && { address }) })}`),
  retry: false, networkMode: 'always',
})
/** Where the screen reaches Aplat. The server says what it knows, and what is wrong with what someone typed. */
const useReach = () => {
  const [typed, type] = useState<string>()
  const [asked, settle] = useState<string>()
  useEffect(() => { const timer = setTimeout(() => settle(typed), PAUSE); return () => clearTimeout(timer) }, [typed])
  const { data, error } = useQuery({ ...reachAt(asked), refetchInterval: ({ state }) => (state.error ? AGAIN : false) })
  const isSettled = typed === asked && Boolean(data ?? error)
  return { shown: typed ?? data?.address ?? '', type, address: isSettled && !error ? data?.address ?? null : null, isProven: data?.isProven ?? false, others: data?.others ?? [], isSettled, error }
}

/** Where a screen looks for Aplat. Someone only sees it when Aplat could not find itself there, or when they open it. */
function Address({ name, reach: { shown, type, address, isProven, others, isSettled, error } }: { name: string, reach: ReturnType<typeof useReach> }) {
  const isUnsure = isSettled && (Boolean(error) || !address || !isProven)
  const [isOpen, open] = useState(false)
  return (
    <details open={isOpen || isUnsure} onToggle={({ currentTarget }) => open(currentTarget.open)} className="max-w-[62ch] text-xs">
      <summary className="cursor-pointer text-muted-foreground">Address of this Aplat</summary>
      <div className="flex flex-col gap-1 pt-2.5">
        <label className="flex flex-col gap-1 self-start text-muted-foreground">{name} looks for it at<input value={shown} onChange={(event) => type(event.target.value)} placeholder="192.168.0.5:4180" autoCapitalize="none" autoComplete="off" spellCheck={false} aria-invalid={Boolean(error)} className="h-(--control-h) w-58 rounded-lg border border-input bg-surface px-3 text-base text-foreground aria-invalid:border-danger" /></label>
        <Status tone={error ? 'danger' : 'neutral'}>{!isSettled ? 'Looking' : error ? error.message
          : !address ? 'Aplat does not know its own number in your home. It is that of the computer that it runs on, and your router shows it in its list of devices. The port is usually 4180.'
          : isProven ? undefined : `Aplat did not find itself at ${address}. Look whether the number and the port are right. If they are, go on.`}</Status>
        {others.length > 0 && <div className="flex flex-wrap items-center gap-x-2"><span className="text-muted-foreground">It also answers at</span>{others.map((one) => <Button key={one} label={one} intent="quiet" onClick={() => type(one)} />)}</div>}
      </div>
    </details>
  )
}

type Installer = Answers['POST screens/id/installer']
/** These cannot use a cable for this. An iPad says that it is a Mac. Whether this browser can use a cable only the page that installs can know: browsers hide that from a page without https. */
export const isPhone = /Android|iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
/** The installer asks its opener once for what the screen has to know. The key goes only to that window and only to its exact origin. */
const answerOnce = (page: Window, origin: string, given: Installer['given'] & { server: string }) => {
  const hear = (event: MessageEvent) => {
    if (event.source !== page || event.origin !== origin || event.data?.aplat !== 'installer') return
    removeEventListener('message', hear)
    page.postMessage({ aplat: 'screen', ...given }, origin)
  }
  addEventListener('message', hear)
}
export const askInstaller = (id: string) => ask<Installer>(`screens/${id}/installer`, {})
/** Else the key could go to whatever has that address on this computer. */
const isOutOfReach = (installer: string) => !isHere && installer.includes('.localhost')
/** Only works right after a press. `server` is where the screen reaches Aplat. */
export const openInstaller = ({ installer, given }: Installer, server: string): 'open' | 'blocked' | 'no-page' => {
  if (!installer || isOutOfReach(installer)) return 'no-page'
  const page = window.open(installer)
  if (!page) return 'blocked'
  answerOnce(page, new URL(installer).origin, { ...given, server })
  return 'open'
}
/** Behind the address of the page of a screen, when the browser did not let the page before it open the installer. */
export const BLOCKED = '?blocked'

const small = 'max-w-[62ch] text-xs text-muted-foreground'
function Install({ screen: { id, name }, reach }: { screen: Screen, reach: ReturnType<typeof useReach> }) {
  const { data, error } = useQuery({ queryKey: ['installer', id], queryFn: () => askInstaller(id), networkMode: 'always', gcTime: 0 })
  if (error) return <Alert tone="danger" title={error.message} />
  if (!data) return <span className="loading-in"><Bone className="h-(--control-h) w-28" /></span>
  if (!data.installer) return <Alert title="The page that installs is not there yet" body="Build it with pnpm install, and then with pnpm build in the folder “installer”." />
  if (isOutOfReach(data.installer)) return <Alert title="This works only on the computer that runs Aplat" body={`Open http://localhost:${new URL(data.installer).port} there, with the screen on its cable.`} />
  const open = () => {
    if (!reach.address) throw new Error('There is no address for the screen yet. Look at what stands below it.')
    if (openInstaller(data, reach.address) === 'blocked') throw new Error('Your browser did not open the page. Allow this address to open windows, then try again.')
  }
  return <>{location.search === BLOCKED && <Alert title="Your browser did not open the page that installs" body="Allow this address to open windows, or press Install." />}<Button label="Install" icon="download" intent="primary" onClick={open} /><Address name={name} reach={reach} /></>
}

const Waiting = ({ name }: { name: string }) => <p role="status" className="flex items-center gap-3 text-xs"><span aria-hidden className="size-2.5 animate-pulse rounded-full bg-foreground" />Waiting for {name}</p>
const stepsByCable = (screen: Screen, reach: ReturnType<typeof useReach>, shows: string | null) => [
  { title: 'Plug it in', content: isPhone ? <Alert title="This needs a computer" body={`Open Aplat there in Chrome, Edge or Firefox. ${screen.name} gets its software over a USB cable, and this device cannot do that.`} /> : <p className={small}>With a USB cable to this computer.</p> },
  { title: 'Install Aplat on it', content: <><p className={small}>It replaces the software that is on it now, and keeps the Wi-Fi. Only this once: later updates come over Wi-Fi.</p>{!isPhone && <Install screen={screen} reach={reach} />}</> },
  { title: shows ? `It shows ${shows}` : 'Choose what it shows', content: <Waiting name={screen.name} /> },
]

const Shown = ({ children }: { children: string }) => <b className="font-medium break-all select-all">{children}</b>
function useTrmnlSteps(screen: Screen, reach: ReturnType<typeof useReach>) {
  const [change, near] = [useChange(), useNear().data]
  return [
    { title: 'Let it ask for its Wi-Fi', content: <p className={small}>As when it was new. It opens a Wi-Fi of its own. Connect your phone to that.</p> },
    { title: 'Choose your Wi-Fi there', content: <><p>As its server enter <Shown>{`http://${reach.address ?? '…'}`}</Shown></p><Address name={screen.name} reach={reach} /></> },
    { title: 'Say that it is yours', content: (
      <>
        {near?.strangers.map((mac) => (
          <Alert key={mac} title={`A TRMNL asks to come in: ${mac}`} body="Compare it with the number on its back, when there are more in your house." action={{ label: 'This is mine', done: 'It gets its key when it asks again, in a few minutes or when you press its button', onClick: () => change(`screens/${screen.id}`, { mac }) }} />
        ))}
        <Waiting name={screen.name} />
      </>
    ) },
  ]
}

/** The short address works for ten minutes after someone last looked at it here. */
const RENEW = 4 * 60_000
function useAddressSteps({ id, name, touch }: Screen, reach: ReturnType<typeof useReach>, isWanted: boolean, isBrowser: boolean) {
  const { data, error } = useQuery({ queryKey: ['invite', id], queryFn: () => ask<Answers['POST screens/id/invite']>(`screens/${id}/invite`, {}), refetchInterval: RENEW, networkMode: 'always', enabled: isWanted })
  return [
    { title: isBrowser ? 'Open this address in its browser' : 'Let its software load this picture, again and again', content: (
      <>
        {error && !data && <Alert tone="danger" title={error.message} />}
        {data && reach.address && <p className="font-heading text-xl break-all select-all">{reach.address + data.path}</p>}
        <p className={small}>{isBrowser ? 'It works while this page is open.' : 'The first answer leads to the address that stays.'}</p>
        <Address name={name} reach={reach} />
      </>
    ) },
    { title: isBrowser ? 'Leave its browser open' : 'It shows its picture', content: <>{isBrowser && <p className={small}>It gets a new picture every 15 minutes by itself{touch && ', and at once when you press on it'}.</p>}<Waiting name={name} /></> },
  ]
}

/** What someone has to do before a new screen shows anything. `shows` is the name of its dashboard. */
export function FirstStep({ screen, shows }: { screen: Screen, shows: string | null }) {
  const { joins } = deviceOf(screen)
  const reach = useReach()
  const [trmnl, byAddress] = [useTrmnlSteps(screen, reach), useAddressSteps(screen, reach, ['browser', 'address'].includes(joins), joins === 'browser')]
  return <Steps items={joins === 'cable' ? stepsByCable(screen, reach, shows) : joins === 'trmnl' ? trmnl : byAddress} />
}
