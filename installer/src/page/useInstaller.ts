import { useCallback, useEffect, useRef, useState } from 'react'
import { REACHED, Stuck, deviceFor, sizeOf } from '../install.ts'
import type * as installer from '../install.ts'
import type { Cable, Found, Given, Reached, Say, Tell, Way, Wifi } from '../install.ts'
import { ALONE, INSTALL, LINK, LOOK, OPENING, UPDATE, connectTo, isWifiTrouble, known, readyFor, stepOf, troubleOf, working } from './view.ts'
import type { Plan, View } from './view.ts'

/** All that reaches out of the page, so that a mock can take its place. */
export type Does = Pick<typeof installer, 'ways' | 'askAplat' | 'knownPort' | 'choose' | 'greet' | 'look' | 'install' | 'connectBy'>
export type Line = { seconds: number, text: string, isFromScreen: boolean, /** What it speaks of, to save it. */ copied?: Found }

/** Which Wi-Fi the screen gets: undefined for the one that it has, and null to choose from what it hears. */
export type WifiChoice = Wifi | null | undefined

/** After an installation the screen needs a moment before it answers. */
const HELLOS_AFTER_START = 12

/** The one that opened this page. It can be closed in the meantime. */
export const opener = () => {
  const one = window.opener as Window | null
  return one && !one.closed ? one : null
}

/** The whole way from the cable to a screen that works. Each piece of work ends in what the page shows next. */
export const useInstaller = (does: Does) => {
  const [view, setView] = useState(OPENING)
  const [lines, setLines] = useState<readonly Line[]>([])
  const [given, setGiven] = useState<Given | null>(null)
  const device = deviceFor(given?.model)
  /** What is on the cable. No picture depends on it. `cable` is null when the software on the screen does not speak over it. */
  const held = useRef<{ port: SerialPort | null, cable: Cable | null, found: Found | null }>({ port: null, cable: null, found: null })
  const isBusy = useRef(false)

  const write = useCallback((line: Omit<Line, 'seconds'>) => setLines((all) => [...all, { ...line, seconds: Math.floor(performance.now() / 1000) }]), [])
  const say: Say = useCallback((text, isFromScreen = false) => write({ text, isFromScreen }), [])
  const hangUp = async () => {
    const { cable } = held.current
    held.current.cable = null
    await cable?.close()
  }

  /** Shows a piece of work. What it says goes into the log once, and its ink never sinks. */
  const shower = () => {
    let [title, most] = ['', 0]
    return (next: View) => {
      if (next.stage.at !== 'working') return
      if (next.title !== title) say(next.title)
      title = next.title
      most = Math.max(most, next.stage.done)
      setView({ ...next, stage: { at: 'working', done: most } })
    }
  }
  type Show = ReturnType<typeof shower>
  const tellIn = (plan: Plan, show: Show): Tell => ({ step, done }) => show(stepOf(plan, step, done))

  /** One piece of work at a time. */
  const run = async (work: (show: Show) => Promise<View>, typed?: Wifi) => {
    if (isBusy.current) return
    isBusy.current = true
    try {
      setView(await work(shower()))
    } catch (error) {
      const next = troubleOf(error, device, view, typed)
      if (error instanceof Stuck && error.why === 'cut-off') await hangUp()
      if (held.current.port) say(next.title)
      setView(next)
    } finally {
      isBusy.current = false
    }
  }

  const reopen = async () => {
    const { port } = held.current
    held.current.cable ??= port && ((await does.greet(port, HELLOS_AFTER_START, say))?.cable ?? null)
    return held.current.cable
  }
  const askForWifi = async (show: Show, trouble?: Reached, typed?: Wifi): Promise<View> => {
    const cable = await reopen()
    // Whoever only has to correct a letter keeps the list.
    const networks = view.stage.at === 'wifi' && trouble ? view.stage.networks : await cable?.networks((done) => show(working('Looking for networks', 'These are the ones that the screen hears.', done))) ?? []
    const [title, text] = trouble ? REACHED[trouble] : ['Which Wi-Fi?']
    return { title, text, isTrouble: trouble !== undefined, stage: { at: 'wifi', networks, canLook: cable !== null, typed } }
  }
  const end = async (reached: Reached | null, show: Show, typed?: Wifi): Promise<View> => {
    if (reached === null || isWifiTrouble(reached)) return askForWifi(show, reached ?? undefined, typed)
    const [title, next] = REACHED[reached]
    if (reached === 'server') {
      await hangUp()
      return { title, text: next, stage: { at: 'works' } }
    }
    return { title, text: reached === 'no-server' ? `${next} The screen keeps looking by itself, also without the cable.` : next, isTrouble: true, stage: { at: 'lost' } }
  }

  const lookInside = async (show: Show, plan: Plan) => {
    await hangUp()
    const found = await does.look(held.current.port!, device.cable, tellIn(plan, show), say)
    write({ text: `Copied ${sizeOf(found.copy)} of old settings`, isFromScreen: false, copied: found })
    held.current.found = found
    return found
  }
  const meet = async (port: SerialPort, show: Show) => {
    held.current.port = port
    show(stepOf(LOOK, 'find', 0))
    const met = await does.greet(port, undefined, say)
    if (!met) return readyFor(await lookInside(show, LOOK), device)
    held.current.cable = met.cable
    return known(met.ready === 'set', await met.cable.version())
  }

  const connect = (way: Way) => run(async (show) => {
    await hangUp()
    return meet(await does.choose(device.cable, way), show)
  })
  const join = (wifi?: Wifi) => run(async (show) => {
    const cable = await reopen()
    if (!cable) throw new Stuck('silent')
    return end(await does.connectBy(cable, { link: given!, wifi }, tellIn(LINK, show)), show, wifi)
  }, wifi)
  /** What asks for it asks whether this is the right device when the screen does not say so, and a press there is the yes. */
  const put = async (found: Found, wifi: Wifi | null | undefined, plan: Plan, show: Show) => {
    const answer = await fetch(`./firmware/${given!.version}.bin`)
    if (!answer.ok) throw new Stuck('image')
    const work = { image: await answer.bytes(), found, wifi, link: given!, device: device.cable, isSure: true }
    const { reached } = await does.install(held.current.port!, work, tellIn(plan, show), say)
    return end(reached, show, wifi ?? undefined)
  }
  const install = (wifi: WifiChoice) => run((show) => put(held.current.found!, wifi, INSTALL, show), wifi ?? undefined)
  const update = (wifi: WifiChoice) => run(async (show) => put(await lookInside(show, UPDATE), wifi, UPDATE, show), wifi ?? undefined)
  const chooseWifi = () => run((show) => askForWifi(show))

  const open = () => run(async (show) => {
    if (!does.ways().length) throw new Stuck('no-browser')
    const told = await does.askAplat()
    if (!told) return ALONE
    const { cable, ...one } = deviceFor(told.model)
    setGiven(told)
    // Without a press, when there is only one to choose.
    const port = await does.knownPort(cable)
    return port ? meet(port, show) : connectTo({ ...one, cable })
  })
  useEffect(() => { void open() }, [])

  const isWaiting = view.stage.at === 'connect'
  useEffect(() => {
    if (!isWaiting || !('serial' in navigator)) return
    const plugged = async () => {
      const port = await does.knownPort(device.cable)
      if (port) await run((show) => meet(port, show))
    }
    navigator.serial.addEventListener('connect', plugged)
    return () => navigator.serial.removeEventListener('connect', plugged)
  }, [isWaiting, device])

  const isWorking = view.stage.at === 'working'
  useEffect(() => {
    if (!isWorking) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', ask)
    return () => removeEventListener('beforeunload', ask)
  }, [isWorking])

  return {
    view, lines, device, server: given?.server, newest: given?.firmware, connect, install, update, chooseWifi,
    retry: () => join(),
    link: (wifi: WifiChoice) => (wifi === null ? chooseWifi() : join(wifi)),
    /** Over the cable when the screen speaks, and else with one more installation. */
    joinWith: (wifi: Wifi) => (held.current.cable ? join(wifi) : install(wifi)),
  }
}
