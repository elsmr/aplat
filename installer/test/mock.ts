/** Scenes for `/?mock=<name>` in `pnpm dev`: a screen that is not there and only plays its part. `states.html` shows them all. */
import type { Cable, Found, Reached, Say, Step, Tell } from '../src/install.ts'
import { Stuck } from '../src/install.ts'
import type { Does } from '../src/page/useInstaller.ts'

type Scene = {
  label: string
  /** Presses these by itself, and types what comes after "password:". Then it goes fast. */
  presses?: readonly string[]
  runs?: Found['runs']
  knowsWifi?: false
  /** It has Aplat, and speaks over the cable. */
  speaks?: true
  version?: string
  /** Stands still here. */
  stops?: readonly [Step, number]
  breaks?: readonly [Step, number]
  reached?: Reached
  opener?: false
  browser?: false
  list?: 'empty'
}
const [CHOOSE, INSTALL, CONNECT] = ['Choose the screen', 'Install', 'Connect']
const [NEWEST, OLDER] = ['1.4.0 2026-12-30 14:00', '1.3.0 2026-12-12 09:30']
const WIFI = [CONNECT, 'Kastanje', 'password:under the tree', 'Join']

export const SCENES: Record<string, Scene> = {
  new: { label: 'A new screen' },
  known: { label: 'A screen that has Aplat', speaks: true, version: OLDER },

  connect: { label: 'Connect', presses: [] },
  reading: { label: 'Looking', presses: [CHOOSE], stops: ['copy', 0.45] },
  ready: { label: 'Ready to install', presses: [CHOOSE] },
  writing: { label: 'Installing', presses: [CHOOSE, INSTALL], stops: ['write', 0.58] },
  joining: { label: 'Joining the Wi-Fi', presses: [CHOOSE, INSTALL], stops: ['join', 0.3] },
  works: { label: 'It works', presses: [CHOOSE, INSTALL] },

  again: { label: 'Has Aplat already', presses: [CHOOSE], speaks: true },
  outdated: { label: 'Has an older Aplat', presses: [CHOOSE], speaks: true, version: OLDER },
  wifi: { label: 'Choose a Wi-Fi', presses: [CHOOSE, CONNECT], speaks: true, knowsWifi: false },

  empty: { label: 'Not in the list', presses: [CHOOSE], list: 'empty' },
  unknown: { label: 'May be another device', presses: [CHOOSE], runs: 'unknown' },
  broke: { label: 'Cable pulled out', presses: [CHOOSE, INSTALL], breaks: ['write', 0.58] },
  password: { label: 'Wrong password', presses: [CHOOSE, ...WIFI], speaks: true, knowsWifi: false, reached: 'password' },
  server: { label: 'Aplat does not answer', presses: [CHOOSE, INSTALL], reached: 'no-server' },
  alone: { label: 'Opened without Aplat', opener: false },
  safari: { label: 'Browser without USB', browser: false },
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const NETWORKS = [
  { name: 'Kastanje', dbm: -48, canJoin: true }, { name: 'Café De Linde', dbm: -67, canJoin: true },
  { name: 'Buren', dbm: -71, canJoin: false }, { name: 'Full house', dbm: -80, canJoin: true },
]

const press = async (what: string): Promise<void> => {
  const [, password] = what.match(/^password:(.+)/) ?? []
  const all = [...document.querySelectorAll<HTMLElement>('button, label, input[type=password]')]
  const found = all.find((one) => one.checkVisibility() && !one.matches(':disabled') && (password ? one.matches('input') : !one.matches('input') && one.textContent.startsWith(what)))
  if (!found) return wait(30).then(() => press(what))
  if (password) (found as HTMLInputElement).value = password
  else found.click()
}

export const play = (name: string): Does => {
  const scene = SCENES[name]
  if (scene.opener !== false) window.opener = window
  const pace = scene.presses ? 0.02 : 1
  const pass = async (step: Step, ms: number, tell: Tell, say: Say, lines: readonly (readonly [at: number, text: string, isFromScreen?: boolean])[] = []) => {
    const ticks = Math.ceil(ms * pace / 50)
    let next = 0
    for (let tick = 0; tick <= ticks; tick++) {
      const done = tick / ticks
      const at = Math.min(done, ...[scene.stops, scene.breaks].flatMap((one) => (one?.[0] === step ? [one[1]] : [])))
      tell({ step, done: at })
      while (next < lines.length && lines[next][0] <= at) say(lines[next][1], lines[next++][2])
      if (at < done && scene.breaks) throw new Stuck('cut-off')
      if (at < done) await new Promise(() => {})
      await wait(50)
    }
  }
  let hear: Say = () => {}
  const ends = (reached: Reached) => (reached === 'server' ? [[0.1, 'wifi joined 192.168.1.20', true], [0.9, 'connected', true]] as const
    : reached === 'no-server' ? [[0.1, 'wifi joined 192.168.1.20', true], [0.4, 'no connection: NoServer', true], [0.6, 'knocks at [192.168.1.11, 192.168.1.9]', true], [0.9, 'no connection: NoServer', true]] as const
      : [[0.8, 'wifi password', true]] as const)
  const reached = scene.reached ?? 'server'
  const cable = {
    version: async () => scene.version ?? NEWEST,
    networks: async (passed: (part: number) => void) => {
      await pass('find', 2_000, ({ done }) => passed(done), hear, NETWORKS.map(({ name, dbm, canJoin }, i) => [0.5 + i / 10, `network ${dbm} ${canJoin ? 'yes' : 'no'} ${name}`, true] as const))
      hear(`networks ${NETWORKS.length}`, true)
      return NETWORKS
    },
    close: async () => {},
  } as unknown as Cable
  void (async () => { for (const what of scene.presses ?? []) await press(what) })()

  return {
    ways: () => (scene.browser === false ? [] : ['serial', 'usb']),
    knownPort: async () => null,
    askAplat: async () => (scene.opener === false ? null : { server: '192.168.1.10:4180', id: 'kitchen', key: '0123456789abcdef'.repeat(4), version: '1.4.0', firmware: NEWEST }),
    choose: async () => {
      if (scene.list === 'empty') throw new Stuck('not-chosen')
      return {} as SerialPort
    },
    greet: async (_port, _hellos, say = () => {}) => {
      hear = say
      await wait(600 * pace)
      if (!scene.speaks) return null
      say(`ready 1 ${scene.knowsWifi === false ? 'new' : 'set'}`, true)
      return { cable, ready: scene.knowsWifi === false ? 'new' : 'set' }
    },
    look: async (_port, device, tell = () => {}, say = () => {}) => {
      await pass('find', 1_000, tell, say, [[0, `${device.chip} with ${device.flash} of flash`], [0.5, 'Its address is 3c:dc:75:6f:1a:08']])
      await pass('copy', 6_000, tell, say)
      return { runs: scene.runs ?? 'other', mac: '3c:dc:75:6f:1a:08', wifi: scene.knowsWifi === false ? null : 'Kastanje', copy: new Uint8Array(0x90000) }
    },
    install: async (_port, { device }, tell = () => {}, say = () => {}) => {
      say(`${device.chip} with ${device.flash} of flash`)
      await pass('write', 20_000, tell, say, [[0, 'Writes 16 KB at 0x9000'], [0.02, 'Writes 1.9 MB at 0x10000'], [0.96, 'Writes 8 KB at 0xd000'], [0.97, 'Writes 32 KB at 0x0'], [0.99, 'Writes 4 KB at 0x8000']])
      await pass('start', 2_000, tell, say, [[0.7, `BOOT screen, version ${NEWEST}`, true], [0.9, 'ready 1 set', true]])
      await pass('join', 6_000, tell, say, ends(reached))
      return { version: 'dev', reached }
    },
    connectBy: async (_cable, _to, tell = () => {}) => {
      if (reached === 'password') {
        await pass('join', 3_000, tell, hear, [[0.9, 'tried password', true]])
        return reached
      }
      await pass('join', 3_000, tell, hear, [[0.9, 'tried joined 192.168.1.20', true]])
      hear('kept', true)
      await pass('reach', 5_000, tell, hear, ends(reached))
      return reached
    },
  }
}
