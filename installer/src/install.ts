/**
 * Puts Aplat on a screen, from a page in a browser. It knows no server and draws nothing, and what is special about a
 * device is all in `devices/devices.ts`.
 *
 * The settings hold a password and a key, and so does the copy of the old ones. So `say` only gets sizes and addresses, and
 * nothing goes to the console.
 */
import { ESPLoader, HardReset, Transport, WebUSBSerialPort } from 'esptool-js'
import { devices } from '../../devices/devices.ts'
import type { ByCable, Device } from '../../devices/devices.ts'
import { LOG, answersIn, linesTo, openCable, versionIn, wifiTroubleIn } from './cable.ts'
import type { Cable, Say } from './cable.ts'
import { TABLE, checkedWifi, firmwareAt, givenIn, hasBatteryOn, partsOf, runsOn, wifiOn } from './parts.ts'
import type { Given, Link, Part, Runs, Wifi } from './parts.ts'
import { Stuck } from './stuck.ts'
import type { OnCable, Reached } from './stuck.ts'

export { openCable } from './cable.ts'
export type { Cable, Network, Ready, Say } from './cable.ts'
export type { Given, Link, Runs, Wifi } from './parts.ts'
export { REACHED, Stuck, wordsOf } from './stuck.ts'
export type { OnCable, Reached, Why } from './stuck.ts'

export type Way = 'serial' | 'usb'
export type Step = 'find' | 'copy' | 'write' | 'start' | 'join' | 'reach'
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
  /** What a person typed, instead of the one that the screen knows. Null: leave it out, and ask for it over the cable. */
  wifi?: Wifi | null
  link: Link
  device: ByCable
  /** The person said that it is this device, when `look` found `unknown`. */
  isSure?: boolean
}

const byCable = Object.entries<Device>(devices).flatMap(([model, device]) => (device.joins === 'cable' ? [[model, device] as const] : []))
/** Without a model it is the first, that all had before there were more. */
export const deviceFor = (model = byCable[0][0]): OnCable => {
  const device = new Map(byCable).get(model)
  if (!device) throw new Stuck('other-model')
  return device
}

/**
 * The first is fast enough to lose bytes on a busy computer: the USB chip in the screen holds only about 128 of them until
 * the computer fetches them. Reading a damaged piece again takes less time than going slower from the start.
 */
const SPEEDS = [921_600, 460_800, 115_200]
const TRIES_AT_EACH = 3
/** For one piece. */
const TRIES = TRIES_AT_EACH * SPEEDS.length
/** The four blocks that the helper sends without waiting, so that one answer is enough to end a damaged piece. */
const READ_AT_ONCE = 0x4000
const WRITE_AT_ONCE = 0x10000
const ENOUGH_TO_KNOW_IT = 0x10000
const ANSWERS_WITHIN = 5_000
const STARTS_WITHIN = 15_000
/** A screen that does not find Aplat at its address looks for it in the whole network, which takes about a minute. */
const JOINS_WITHIN = 90_000
/** Instead of 100 seconds, because a lost end of a block looks like this too. */
const SILENCE = 1_000

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const quiet = { clean() {}, writeLine() {}, write() {} }

/** What this browser can do. Empty in Safari. */
export const ways = (): Way[] => (['serial', 'usb'] as const).filter((way) => way in navigator)

/** The only screen that is on a cable now and that this browser was allowed to use before. Null when there is none, or more than one. */
export const knownPort = async ({ usb }: ByCable): Promise<SerialPort | null> => {
  if (!ways().includes('serial')) return null
  const ports = (await navigator.serial.getPorts()).filter((port) => {
    const { usbVendorId, usbProductId } = port.getInfo()
    return usbVendorId === usb.vendor && usbProductId === usb.product
  })
  return ports.length === 1 ? ports[0] : null
}

/** Lets the person choose the screen in a list of the browser. Only works right after a click. */
export const choose = async ({ usb }: ByCable, way: Way = 'serial'): Promise<SerialPort> => {
  if (!ways().includes(way)) throw new Stuck('no-browser')
  try {
    if (way === 'usb') return (await WebUSBSerialPort.requestPort()).asSerialPort()
    return await navigator.serial.requestPort({ filters: [{ usbVendorId: usb.vendor, usbProductId: usb.product }] })
  } catch (cause) {
    throw new Stuck('not-chosen', { cause })
  }
}

/**
 * What `loader.main()` does for this chip, without asking for its revision: esptool-js 0.8.0 reads that where only an
 * older chip has it, and the emulator of this one crashes there.
 */
const startHelper = async (loader: ESPLoader) => {
  loader.chip.getChipRevision = undefined
  await loader.runStub()
  await loader.changeBaud()
}

const connect = async (loader: ESPLoader, { chip, flash }: ByCable) => {
  let isTheChip = false
  try {
    await loader.detectChip()
    isTheChip = loader.chip.CHIP_NAME === chip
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
  if (await loader.detectFlashSize() !== flash) throw new Stuck('other-device')
}

/**
 * After a damaged piece the helper still waits for the answer to it, and takes it only when it has sent everything. Says
 * if it listens again.
 */
const isBack = async (loader: ESPLoader) => {
  try {
    await loader.transport.drainInput(200, ANSWERS_WITHIN)
    await loader.transport.write(new Uint8Array(Uint32Array.of(READ_AT_ONCE).buffer))
    await loader.transport.drainInput(200, ANSWERS_WITHIN)
    await loader.readReg(loader.CHIP_DETECT_MAGIC_REG_ADDR, 500)
    return true
  } catch {
    return false
  }
}

const slowerThan = (speed: number) => SPEEDS.find((other) => other < speed) ?? speed

/** Starts the chip by the lines of the cable, whatever it was doing. */
const startChip = async (port: SerialPort, device: ByCable, baudrate: number, triesLeft = SPEEDS.length): Promise<ESPLoader> => {
  const loader = new ESPLoader({ transport: new Transport(port), baudrate, terminal: quiet })
  loader.FLASH_READ_TIMEOUT = SILENCE
  try {
    await connect(loader, device)
    return loader
  } catch (cause) {
    await loader.transport.disconnect().catch(() => {})
    const stuck = cause instanceof Stuck ? cause : new Stuck('silent', { cause })
    if (triesLeft === 1 || stuck.why !== 'silent') throw stuck
    return startChip(port, device, slowerThan(baudrate), triesLeft - 1)
  }
}

type Line = Awaited<ReturnType<typeof open>>

/** A line to the helper on the chip that repairs itself, so that nobody has to slide a switch for a lost byte. */
const open = async (port: SerialPort, device: ByCable, say: Say) => {
  let speed = SPEEDS[0]
  let loader = await startChip(port, device, speed)
  say(`${device.chip} with ${device.flash} of flash`)
  const close = () => loader.transport.disconnect().catch(() => {})
  /** Does one piece again until it went well: on the same line, or with the chip started again and slower. */
  const sure = async <Result>(piece: (loader: ESPLoader) => Promise<Result>, triesLeft = TRIES): Promise<Result> => {
    try {
      return await piece(loader)
    } catch (cause) {
      if (triesLeft === 1) throw cause
      const isSpeedDone = triesLeft % TRIES_AT_EACH === 1
      if (isSpeedDone || !await isBack(loader)) {
        await close()
        speed = slowerThan(speed)
        say(`Lost some bytes. Starts the chip again, at ${speed} baud`)
        loader = await startChip(port, device, speed).catch(() => { throw cause })
      }
      return sure(piece, triesLeft - 1)
    }
  }
  return { sure, close, loader: () => loader }
}

const over = async <Result>(port: SerialPort, device: ByCable, say: Say, work: (line: Line) => Promise<Result>) => {
  const line = await open(port, device, say)
  try {
    return await work(line)
  } catch (cause) {
    throw cause instanceof Stuck ? cause : new Stuck('cut-off', { cause })
  } finally {
    await line.close()
  }
}

export const sizeOf = ({ length }: Uint8Array) => (length < 1 << 20 ? `${Math.ceil(length / 1024)} KB` : `${(length / (1 << 20)).toFixed(1)} MB`)

/** The library compares a checksum of each piece. */
const read = async ({ sure }: Line, from: number, bytes: number, passed: (part: number) => void = () => {}) => {
  const all = new Uint8Array(bytes)
  for (let at = 0; at < bytes; at += READ_AT_ONCE) {
    all.set(await sure((loader) => loader.readFlash(from + at, READ_AT_ONCE)), at)
    passed((at + READ_AT_ONCE) / bytes)
  }
  return all
}

const write = async ({ sure }: Line, parts: readonly Part[], passed: (part: number) => void, say: Say) => {
  const pieces = parts.flatMap(({ address, data }) => Array.from({ length: Math.ceil(data.length / WRITE_AT_ONCE) }, (_, i) =>
    ({ part: i === 0 ? { address, data } : null, address: address + i * WRITE_AT_ONCE, data: data.subarray(i * WRITE_AT_ONCE, (i + 1) * WRITE_AT_ONCE) })))
  const all = pieces.reduce((sum, { data }) => sum + data.length, 0)
  let done = 0
  for (const { part, ...piece } of pieces) {
    if (part) say(`Writes ${sizeOf(part.data)} at 0x${part.address.toString(16)}`)
    await sure((loader) => loader.writeFlash({
      fileArray: [piece],
      flashMode: 'keep',
      flashFreq: 'keep',
      /** The image has it already. The library would work out a wrong hash for the bootloader. */
      flashSize: 'keep',
      eraseAll: false,
      compress: true,
      reportProgress: (_, written, total) => passed((done + piece.data.length * written / total) / all),
    }))
    done += piece.data.length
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

/** Starts what is on the screen. */
export const leave = async (port: SerialPort) => {
  const transport = new Transport(port)
  try {
    await transport.connect()
    await new HardReset(transport).reset()
  } finally {
    await transport.disconnect()
  }
}

/**
 * Says what is on the other end and copies its settings. Writes nothing. The screen then waits with its old picture and
 * does not fall asleep, so follow with `install`, or with `leave` when the person goes no further. When it fails, the
 * screen goes on with what it did before.
 */
export const look = (port: SerialPort, device: ByCable, tell: Tell = () => {}, say: Say = () => {}): Promise<Found> => over(port, device, say, async (line) => {
  tell({ step: 'find', done: 0 })
  const mac = await line.sure((loader) => loader.chip.readMac(loader))
  say(`Its address is ${mac}`)
  const at = firmwareAt(await read(line, TABLE, READ_AT_ONCE), device)
  const software = await read(line, at, ENOUGH_TO_KNOW_IT)
  tell({ step: 'find', done: 1 })
  tell({ step: 'copy', done: 0 })
  const copy = await read(line, 0, at, (done) => tell({ step: 'copy', done }))
  return { runs: runsOn(copy, software, device), mac, wifi: wifiOn(copy)?.name ?? null, copy }
}).catch(async (cause) => {
  await leave(port).catch(() => {})
  throw cause
})

/** Reads the log of the screen until `find` finds something in it. */
const listen = async <Result>({ transport }: ESPLoader, within: number, find: (log: string) => Result | null, passed: (part: number) => void, tellNew: (log: string) => void) => {
  const started = performance.now()
  for (;;) {
    const bytes = transport.peek()
    tellNew(new TextDecoder().decode(bytes))
    const found = find(new TextDecoder('latin1').decode(bytes))
    const part = (performance.now() - started) / within
    if (found !== null || part >= 1) return found
    passed(part)
    await wait(100)
  }
}

const start = async (loader: ESPLoader, tell: Tell, say: Say, hasWifi: boolean) => {
  const tellNew = linesTo(say)
  tell({ step: 'start', done: 0 })
  loader.transport.flushInput()
  await loader.after()
  const version = await listen(loader, STARTS_WITHIN, versionIn, (done) => tell({ step: 'start', done }), tellNew)
  tell({ step: 'start', done: 1 })
  if (version === null || !hasWifi) return { version, reached: null }
  tell({ step: 'join', done: 0 })
  const reached = await listen(loader, JOINS_WITHIN, reachedIn, (done) => tell({ step: 'join', done }), tellNew)
  tell({ step: 'join', done: 1 })
  return { version, reached }
}

const reasonFor = (lost: string): Reached => (lost === 'NoWifi' ? 'no-wifi' : ['Refused', 'WrongKey'].includes(lost) ? 'refused' : 'no-server')
/** Firmware that speaks over the cable also looks for Aplat at other addresses before it gives up. */
const isLooking = (log: string) => answersIn(log).some((words) => words.startsWith('ready ')) && !/knocks at[^]*no connection/.test(log)
/** The firmware says `connected` only after both sides proved the key. */
export const reachedIn = (log: string): Reached | null => {
  if (/- connected\b/.test(log)) return 'server'
  if (/ is empty\b/.test(log)) return 'empty'
  const wifi = wifiTroubleIn(log)
  if (wifi) return wifi
  const lost = [...log.matchAll(/no connection: (\w+)/g)]
  if (lost.length < 2) return null
  const reason = reasonFor(lost.at(-1)![1])
  return reason === 'no-server' && isLooking(log) ? null : reason
}

/**
 * Tells a screen that has our firmware where its Aplat is, and if needed another Wi-Fi. It first tries the Wi-Fi: when that
 * does not work, it says why and nothing has changed.
 */
export const connectBy = async (cable: Cable, { link, wifi }: { link: Link, wifi?: Wifi }, tell: Tell = () => {}): Promise<Reached> => {
  tell({ step: 'join', done: 0 })
  if (!await cable.set({ ...(wifi && checkedWifi(wifi)), server: link.server, id: link.id, key: link.key })) throw new Stuck('not-kept')
  const trouble = await cable.join((done) => tell({ step: 'join', done }))
  if (trouble) return trouble
  if (!await cable.keep()) throw new Stuck('not-kept')
  tell({ step: 'reach', done: 0 })
  return await cable.start(JOINS_WITHIN, reachedIn, (done) => tell({ step: 'reach', done })) ?? 'no-server'
}

/** The conversation with a screen that has our firmware. Null when other software runs there, or an older version of ours. */
export const greet = async (port: SerialPort, hellos?: number, say?: Say) => {
  const cable = await openCable(port, say)
  try {
    const ready = await cable.hello(hellos)
    if (ready) return { cable, ready }
  } catch (cause) {
    await cable.close()
    throw cause
  }
  await cable.close()
  return null
}

/**
 * Writes everything and waits until it runs. After any `Stuck` it can start again, also with another port. `reached` is null
 * when the screen has no Wi-Fi yet.
 */
export const install = async (port: SerialPort, { image, found, wifi = wifiOn(found.copy), link, device, isSure = false }: Work, tell: Tell = () => {}, say: Say = () => {}): Promise<{ version: string, reached: Reached | null }> => {
  if (found.runs === 'unknown' && !isSure) throw new Stuck('unsure')
  const parts = await partsOf(image, { server: link.server, id: link.id, key: link.key, hasBattery: hasBatteryOn(found.copy), wifi }, device)
  return over(port, device, say, async (line) => {
    if (await line.sure((loader) => loader.chip.readMac(loader)) !== found.mac) throw new Stuck('another')

    tell({ step: 'write', done: 0 })
    await write(line, parts, (done) => tell({ step: 'write', done }), say)

    const loader = line.loader()
    await loader.transport.changeBaudrate(LOG)
    const first = await start(loader, tell, say, wifi !== null)
    /** The log has no checksum, so a missing line can be a lost byte. Starting once more shows it. */
    const { version, reached } = first.reached || (first.version && !wifi) ? first : await start(loader, tell, say, wifi !== null)
    if (version === null) throw new Stuck('not-running')
    return { version, reached: wifi ? reached ?? 'no-server' : null }
  })
}
