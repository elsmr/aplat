/**
 * Puts Aplat on a reTerminal E1003, from a page in a browser. It knows no server and draws nothing.
 *
 * Nothing in here writes to a log. The settings hold a password and a key, and so does the copy of the old ones.
 */
import { ESPLoader, Transport, WebUSBSerialPort } from 'esptool-js'
import { TABLE, TABLE_BYTES, firmwareAt, givenIn, hasBatteryOn, partsOf, runsOn, wifiOn } from './parts.ts'
import type { Given, Link, Runs, Wifi } from './parts.ts'
import { Stuck } from './stuck.ts'
import type { Reached } from './stuck.ts'

export type { Given, Link, Runs, Wifi } from './parts.ts'
export { NOT_IN_THE_LIST, REACHED, Stuck, WAY_BACK } from './stuck.ts'
export type { Reached, Why } from './stuck.ts'

export type Way = 'serial' | 'usb'
export type Step = 'find' | 'copy' | 'write' | 'start' | 'join'
/** `done` goes from 0 to 1 in every step. */
export type Tell = (progress: { step: Step, done: number }) => void
export type Found = {
  runs: Runs
  mac: string
  /** The name of the Wi-Fi that the screen knows already, to show it. Null: ask for one. */
  wifi: string | null
  /** The flash up to the end of the old settings, with passwords in it. After `half` it no longer has the old ones. */
  copy: Uint8Array
}
export type Work = {
  /** What `firmware/run` makes with `IMAGE`. */
  image: Uint8Array
  /** What `look` gave, also for the next try after a `Stuck`. */
  found: Found
  /** Only when the screen knows none, or the person wants another one. */
  wifi?: Wifi
  link: Link
  /** The person said that it is an E1003, when `look` found `unknown`. */
  isSure?: boolean
}

const USB_CHIP = { vendor: 0x1a86, product: 0x7522 }
const FAST = 921_600
/** How fast our firmware writes its log, `LOG_BAUD` in `firmware/src/board.rs`. */
const LOG = 460_800
const ENOUGH_TO_KNOW_IT = 0x10000
const ANSWERS_WITHIN = 5_000
const STARTS_WITHIN = 15_000
/** Twice what the screen itself waits for the Wi-Fi, because the first try can fail in a good Wi-Fi. */
const JOINS_WITHIN = 45_000
/** Instead of 100 seconds, so that a cable that was pulled out is noticed. */
const SILENCE = 5_000

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const quiet = { clean() {}, writeLine() {}, write() {} }

/** What this browser can do. Empty in Safari. */
export const ways = (): Way[] => (['serial', 'usb'] as const).filter((way) => way in navigator)

/** Lets the person choose the screen in a list of the browser. Only works right after a click. */
export const choose = async (way: Way = 'serial'): Promise<SerialPort> => {
  if (!ways().includes(way)) throw new Stuck('no-browser')
  try {
    if (way === 'usb') return (await WebUSBSerialPort.requestPort()).asSerialPort()
    return await navigator.serial.requestPort({ filters: [{ usbVendorId: USB_CHIP.vendor, usbProductId: USB_CHIP.product }] })
  } catch (cause) {
    throw new Stuck('not-chosen', { cause })
  }
}

type Line = { loader: ESPLoader, transport: Transport }

/**
 * What `loader.main()` does for this chip, without asking for its revision: esptool-js 0.8.0 reads that where only an
 * older chip has it, and the emulator of this one crashes there.
 */
const startHelper = async (loader: ESPLoader) => {
  loader.chip.getChipRevision = undefined
  await loader.runStub()
  await loader.changeBaud()
}

const connect = async ({ loader }: Line) => {
  let isTheChip = false
  try {
    await loader.detectChip()
    isTheChip = loader.chip.CHIP_NAME === 'ESP32-S3'
    if (isTheChip) await startHelper(loader)
  } catch (cause) {
    const said = String(cause)
    if (/claim|SecurityError/i.test(said)) throw new Stuck('driver', { cause })
    if (/'open' on|Failed to open/.test(said)) throw new Stuck('taken', { cause })
    throw new Stuck('silent', { cause })
  }
  if (!isTheChip) throw new Stuck('other-device')
  if (loader.secureDownloadMode) throw new Stuck('locked')
  const { flashCryptCnt, parsedFlags } = await loader.getSecurityInfo()
  if (flashCryptCnt || parsedFlags.SECURE_BOOT_EN) throw new Stuck('locked')
  if (await loader.detectFlashSize() !== '32MB') throw new Stuck('other-device')
}

/** Opens the line for one piece of work and always closes it, so that the next try finds it free. */
const over = async <Result>(port: SerialPort, work: (line: Line) => Promise<Result>) => {
  const transport = new Transport(port)
  const loader = new ESPLoader({ transport, baudrate: FAST, terminal: quiet })
  loader.FLASH_READ_TIMEOUT = SILENCE
  try {
    return await work({ loader, transport })
  } catch (cause) {
    throw cause instanceof Stuck ? cause : new Stuck('cut-off', { cause })
  } finally {
    await transport.disconnect().catch(() => {})
  }
}

/**
 * Asks the page of Aplat that opened this one what the screen has to know, so that the key is never in an address. Null
 * when no Aplat opened it, or when it does not answer: it does so only once for each window.
 */
export const askAplat = () => new Promise<Given | null>((resolve, reject) => {
  const aplat: Window | null = window.opener
  if (!aplat) return resolve(null)
  const stop = () => {
    clearTimeout(patience)
    removeEventListener('message', hear)
  }
  const hear = ({ source, data }: MessageEvent) => {
    if (source !== aplat || Object(data).aplat !== 'screen') return
    stop()
    try {
      resolve(givenIn(data))
    } catch (error) {
      reject(error)
    }
  }
  const patience = setTimeout(() => {
    stop()
    resolve(null)
  }, ANSWERS_WITHIN)
  addEventListener('message', hear)
  /** To any address, because nobody knows that of a home. It says nothing but that this page is ready. */
  aplat.postMessage({ aplat: 'installer' }, '*')
})

/**
 * Says what is on the other end and copies its settings. Writes nothing. The screen then waits with its old picture and
 * does not fall asleep, so follow with `install`, or with `leave` when the person goes no further.
 */
export const look = (port: SerialPort, tell: Tell = () => {}): Promise<Found> => over(port, async (line) => {
  tell({ step: 'find', done: 0 })
  await connect(line)
  const { loader } = line
  const mac = await loader.chip.readMac(loader)
  const at = firmwareAt(await loader.readFlash(TABLE, TABLE_BYTES))
  const software = await loader.readFlash(at, ENOUGH_TO_KNOW_IT)
  tell({ step: 'find', done: 1 })
  tell({ step: 'copy', done: 0 })
  const copy = await loader.readFlash(0, at, (_, read, all) => tell({ step: 'copy', done: read / all }))
  return { runs: runsOn(copy, software), mac, wifi: wifiOn(copy)?.name ?? null, copy }
})

/** Starts what is on the screen. */
export const leave = (port: SerialPort) => over(port, async (line) => {
  await connect(line)
  await line.loader.after()
})

/** Reads the log of the screen until `find` finds something in it. */
const listen = async <Result>({ transport }: Line, within: number, find: (log: string) => Result | null, passed: (part: number) => void) => {
  const started = performance.now()
  for (;;) {
    const found = find(new TextDecoder('latin1').decode(transport.peek()))
    const part = (performance.now() - started) / within
    if (found !== null || part >= 1) return found
    passed(part)
    await wait(100)
  }
}

const start = async (line: Line, tell: Tell) => {
  tell({ step: 'start', done: 0 })
  await line.transport.changeBaudrate(LOG)
  line.transport.flushInput()
  await line.loader.after()
  const version = await listen(line, STARTS_WITHIN, (log) => log.match(/BOOT \w+, version ([^\r\n\x1b]+)[\r\n\x1b]/)?.[1] ?? null, (done) => tell({ step: 'start', done }))
  if (version === null) throw new Stuck('not-running')
  tell({ step: 'start', done: 1 })
  return version
}

const reasonFor = (lost: string): Reached => (lost === 'NoWifi' ? 'no-wifi' : ['Refused', 'WrongKey'].includes(lost) ? 'refused' : 'no-server')
/** The firmware says `connected` only after both sides proved the key. */
export const reachedIn = (log: string): Reached | null => {
  if (/- connected\b/.test(log)) return 'server'
  if (/ is empty\b/.test(log)) return 'empty'
  const lost = [...log.matchAll(/no connection: (\w+)/g)]
  return lost.length > 1 ? reasonFor(lost.at(-1)![1]) : null
}

/** Writes everything and waits until it runs. After any `Stuck` it can start again, also with another port. */
export const install = (port: SerialPort, { image, found, wifi, link, isSure = false }: Work, tell: Tell = () => {}): Promise<{ version: string, reached: Reached }> => over(port, async (line) => {
  if (found.runs === 'unknown' && !isSure) throw new Stuck('unsure')
  const parts = await partsOf(image, { server: link.server, id: link.id, key: link.key, hasBattery: hasBatteryOn(found.copy), wifi: wifi ?? wifiOn(found.copy) ?? { name: '', password: '' } })
  const { loader } = line
  await connect(line)
  if (await loader.chip.readMac(loader) !== found.mac) throw new Stuck('another')

  const before = parts.map((_, i) => parts.slice(0, i).reduce((sum, { data }) => sum + data.length, 0))
  const all = parts.reduce((sum, { data }) => sum + data.length, 0)
  tell({ step: 'write', done: 0 })
  await loader.writeFlash({
    fileArray: parts,
    flashMode: 'keep',
    flashFreq: 'keep',
    /** The image has it already. The library would work out a wrong hash for the bootloader. */
    flashSize: 'keep',
    eraseAll: false,
    compress: true,
    reportProgress: (i, written, total) => tell({ step: 'write', done: (before[i] + parts[i].data.length * written / total) / all }),
  })

  const version = await start(line, tell)
  tell({ step: 'join', done: 0 })
  const reached = await listen(line, JOINS_WITHIN, reachedIn, (done) => tell({ step: 'join', done }))
  tell({ step: 'join', done: 1 })
  return { version, reached: reached ?? 'no-server' }
})
