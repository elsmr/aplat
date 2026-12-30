import { useEffect, useRef } from 'react'
import { Anchor, Button, Facts } from '@elsmr/aplat-design'
import { cn } from 'cn'
import type { OnCable } from '../install.ts'
import { Glass } from './Glass.tsx'
import { Log } from './Log.tsx'
import { Setup, aplatAt } from './Setup.tsx'
import { WifiForm } from './WifiForm.tsx'
import { isNewer } from './view.ts'
import { opener, useInstaller } from './useInstaller.ts'
import type { Does } from './useInstaller.ts'

/** A line never ends in the middle of the word. */
const whole = (text: string) => text.replaceAll('Wi-Fi', 'Wi-\u2060Fi')

const Actions = ({ children }: { children: React.ReactNode }) => <div className="flex flex-wrap gap-2">{children}</div>
/** A page that another one opened may close itself, and the browser then shows that one. */
const Back = ({ intent }: { intent?: 'primary' }) => {
  const aplat = opener()
  return aplat && <Button intent={intent} label="Back to Aplat" onClick={() => { aplat.focus(); close() }} />
}

const NotInList = ({ device }: { device: OnCable }) => (
  <ul className="border-t">{device.cable.notInList.map(({ when, next, link }) => (
    <li key={when} className="border-b py-3"><p className="font-medium">{when}</p><p className="text-muted-foreground">{next}{link && <> <Anchor href={link} className="link">How</Anchor></>}</p></li>
  ))}</ul>
)

const Restore = ({ device: { cable: { maker } } }: { device: OnCable }) => <p className="text-xs text-muted-foreground">Restore {maker.name}’s firmware <Anchor href={maker.wayBack} className="link">here</Anchor></p>

export const Installer = ({ does }: { does: Does }) => {
  const { view: { title, text, isTrouble, stage }, lines, device, server = '', newest, connect, install, update, link, retry, chooseWifi, joinWith } = useInstaller(does)
  const heading = useRef<HTMLHeadingElement>(null)
  const isWorking = stage.at === 'working'
  // What was pressed is gone, and a screen reader goes on from here.
  useEffect(() => { if (!isWorking) heading.current?.focus({ preventScroll: true }) }, [isWorking, title])
  return (
    <div className="mx-auto flex min-h-svh max-w-280 flex-col gap-y-8 px-5 py-6 md:px-10 md:gap-y-14">
      <header><span role="img" aria-label="Aplat" className="logo h-8" /></header>
      <main className="grid gap-x-16 gap-y-8 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:grid-rows-[auto_1fr]">
        <Glass device={device} stage={stage} />
        <div className="flex flex-col gap-6 md:row-span-2">
          <div role="status" className="flex flex-col gap-3">
            <h1 ref={heading} tabIndex={-1} className={cn('text-[2.5rem] leading-[1.05] font-medium tracking-tight text-balance', isTrouble && 'text-danger')}>{title}</h1>
            {text && <p className="max-w-prose text-pretty">{whole(text)}</p>}
          </div>
          {stage.at === 'alone' && <p>No Aplat yet? <Anchor href="https://github.com/elsmr/aplat/blob/main/docs/guide/start.md" className="link">Start here</Anchor></p>}
          {isWorking && <progress max={1} value={stage.done} aria-label={title} className="sr-only" />}
          {stage.at === 'connect' && (
            <>
              <Actions>
                <Button intent="primary" label="Choose the screen" onClick={() => connect('serial')} />
                {stage.isMissing && does.ways().length > 1 && <Button intent="quiet" label="Connect in another way" onClick={() => connect('usb')} />}
              </Actions>
              {stage.isMissing && <NotInList device={device} />}
            </>
          )}
          {stage.at === 'known' && (
            <Setup server={server} version={stage.version} newest={newest} wifi={stage.hasWifi ? 'The one it has' : null} actions={isNewer(newest, stage.version)
              ? [{ label: 'Update and connect', onGo: update }, { label: 'Only connect', onGo: link }]
              : [{ label: 'Connect', onGo: link }, { label: 'Install again', onGo: update }]} />
          )}
          {stage.at === 'ready' && (
            <Setup server={server} wifi={stage.found.wifi} listHint="After installing" actions={[{ label: stage.found.runs === 'unknown' ? 'Yes, install Aplat' : 'Install', onGo: install }]}>
              {['other', 'unknown'].includes(stage.found.runs) && <Restore device={device} />}
            </Setup>
          )}
          {stage.at === 'wifi' && <WifiForm networks={stage.networks} typed={stage.typed} onJoin={joinWith} onLook={stage.canLook ? chooseWifi : undefined} />}
          {stage.at === 'works' && <Actions><Back intent="primary" /></Actions>}
          {stage.at === 'lost' && <><Facts className="border-t" items={[aplatAt(server)]} /><Actions><Button intent="primary" label="Try again" onClick={retry} /><Back /></Actions></>}
        </div>
        {lines.length > 0 && <Log lines={lines} />}
      </main>
    </div>
  )
}
