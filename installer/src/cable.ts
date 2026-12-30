/**
 * What this page and our firmware say to each other over the cable. The rules are at the top of `protocol/src/cable.rs`.
 *
 * Any line can get damaged or lost, in both directions, so everything is asked again. That never hurts.
 */
import type { Link, Wifi } from './parts.ts'
import { Stuck } from './stuck.ts'
import type { Reached } from './stuck.ts'

/** How fast our firmware writes its log, `LOG_BAUD` in `firmware/src/board.rs`. */
export const LOG = 460_800
const VERSION = 1
/** For the answers that take no work. */
const SOON = 1_000
const NETWORKS_WITHIN = 15_000
const BOOTS_WITHIN = 5_000
const TRIES_WITHIN = 60_000
/** Opening the port can start the screen again. */
const HELLOS = 4

export type Network = { name: string, dbm: number, canJoin: boolean }
/** The Wi-Fi that a screen has, whether it works or not, is `set`. */
export type Ready = 'set' | 'new'
/** One line for the log that a person can read. `isFromScreen` for what the screen said itself. Never a password or a key. */
export type Say = (text: string, isFromScreen?: boolean) => void
type Why = Extract<Reached, 'password' | 'not-found' | 'security' | 'no-address' | 'no-wifi'>

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** CRC-32 as in zlib. */
const sumOf = (words: string) => {
  const sum = new TextEncoder().encode(words).reduce((sum, byte) =>
    Array.from({ length: 8 }).reduce<number>((one) => one >>> 1 ^ (one & 1 && 0xedb88320), sum ^ byte), -1)
  return (~sum >>> 0).toString(16).padStart(8, '0')
}
export const lineOf = (words: string) => `>${sumOf(words)} ${words}\n`

/** What the screen said in its log, without what got damaged. */
export const answersIn = (log: string) =>
  [...log.matchAll(/<([0-9a-f]{8}) ([^\r\n\x1b]+)(?=[\r\n\x1b])/g)].flatMap(([, sum, words]) => (sumOf(words) === sum ? [words] : []))

const readable = (line: string) => line.replace(/\x1b\[[\d;]*m/g, '').replace(/^\s*(INFO|WARN|ERROR) - /, '').replace(/<[0-9a-f]{8} /, '').trim()
/** Other software can write at another speed, and then its lines are noise. */
const isNoise = (line: string) => /[\ufffd\x00-\x08\x0e-\x1f]/.test(line)
/** Give it the whole log each time. It says the lines that are new and complete. */
export const linesTo = (say: Say) => {
  let told = 0
  return (log: string) => {
    const end = log.lastIndexOf('\n') + 1
    if (end <= told) return
    for (const line of log.slice(told, end).split('\n').map(readable)) if (line && !isNoise(line)) say(line, true)
    told = end
  }
}

const WHY: Record<string, Why> = { password: 'password', 'not-found': 'not-found', security: 'security', 'no-address': 'no-address', failed: 'no-wifi' }
const readyIn = (answers: readonly string[]) => answers.map((words) => words.match(/^ready (\d+) (set|new)$/)).findLast((found) => found !== null)
const networkIn = (words: string): Network | null => {
  const [, dbm, can, name] = words.match(/^network (-?\d+) (yes|no) (.+)$/s) ?? []
  return name ? { name, dbm: Number(dbm), canJoin: can === 'yes' } : null
}

/** What our firmware says when it starts. */
export const versionIn = (log: string) => log.match(/BOOT \w+, version ([^\r\n\x1b]+)[\r\n\x1b]/)?.[1] ?? null

/** Null for a Wi-Fi that works, or as long as the screen is not sure. */
export const wifiTroubleIn = (log: string): Why | null => {
  const last = answersIn(log).findLast((words) => words.startsWith('wifi '))?.slice('wifi '.length)
  return !last || last === 'failed' || last.startsWith('joined ') ? null : WHY[last] ?? null
}

/** Starts what is on the screen, by the lines of the cable. The same as `HardReset` of esptool-js. */
const restart = async (port: SerialPort) => {
  await port.setSignals({ dataTerminalReady: false, requestToSend: true })
  await wait(100)
  await port.setSignals({ dataTerminalReady: false, requestToSend: false })
}

export type Cable = Awaited<ReturnType<typeof openCable>>

/** The port stays open until `close`, so that the screen is not started again between two questions. */
export const openCable = async (port: SerialPort, say: Say = () => {}) => {
  try {
    await port.open({ baudRate: LOG, bufferSize: 65_536 })
  } catch (cause) {
    throw new Stuck('taken', { cause })
  }
  let log = ''
  const tellNew = linesTo(say)
  let isGone = false
  const reader = port.readable!.getReader()
  const decoder = new TextDecoder()
  const reading = (async () => {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      log += decoder.decode(value, { stream: true })
      tellNew(log)
    }
  })().catch(() => {}).finally(() => { isGone = true })

  const write = async (text: string) => {
    try {
      const writer = port.writable!.getWriter()
      await writer.write(new TextEncoder().encode(text)).finally(() => writer.releaseLock())
    } catch (cause) {
      throw new Stuck('cut-off', { cause })
    }
  }
  /** Looks at what came after `from`, until it finds something. */
  const until = async <Result>(from: number, within: number, find: (log: string) => Result | null, passed: (part: number) => void = () => {}) => {
    const started = performance.now()
    for (;;) {
      const found = find(log.slice(from))
      const part = (performance.now() - started) / within
      if (found !== null || part >= 1) return found
      if (isGone) throw new Stuck('cut-off')
      passed(part)
      await wait(20)
    }
  }

  const LOST = Symbol()
  /** Null when there is no answer to this after all tries, or the screen does not know these words. */
  const ask = async <Result>(words: string, find: (answers: readonly string[]) => Result | null, tries = 5): Promise<Result | null> => {
    for (let i = 0; i < tries; i++) {
      const from = log.length
      await write(lineOf(words))
      const found = await until(from, SOON, (log) => {
        const answers = answersIn(log)
        return find(answers) ?? (answers.includes('again') || answers.includes('unknown') ? LOST : null)
      })
      if (found !== null && found !== LOST) return found as Result
      if (answersIn(log.slice(from)).includes('unknown')) return null
    }
    return null
  }
  /**
   * For what takes long. The screen does one thing after the other, so when it answers the `hello` that follows, the answer
   * in front of that got lost, and nobody has to wait for the end.
   */
  const askSlowly = async <Result>(words: string, within: number, find: (answers: readonly string[]) => Result | null, passed: (part: number) => void) => {
    for (let i = 0; i < 3; i++) {
      const from = log.length
      await write(lineOf(words) + lineOf('hello'))
      const isReady = (log: string) => readyIn(answersIn(log)) ? true : null
      await until(from, within, (log) => isReady(log) ?? (find(answersIn(log)) === null ? null : true), passed)
      await until(from, SOON, isReady)
      const found = find(answersIn(log.slice(from)))
      if (found !== null) return found
    }
    return null
  }

  const start = async <Result>(within: number, find: (log: string) => Result | null, passed?: (part: number) => void) => {
    const from = log.length
    await restart(port).catch((cause) => { throw new Stuck('cut-off', { cause }) })
    return until(from, within, find, passed)
  }

  return {
    /** The screen only says it when it starts, so this starts it again if it has to. Null when it says nothing. */
    version: async () => versionIn(log) ?? start(BOOTS_WITHIN, versionIn),
    /** Null when nobody answers who speaks like this: other software, or an older version of ours. */
    hello: async (tries = HELLOS): Promise<Ready | null> => {
      const found = await ask('hello', (answers) => readyIn(answers) ?? null, tries)
      return found && Number(found[1]) === VERSION ? found[2] as Ready : null
    },
    /** What the screen hears, the strongest first. Empty when it cannot tell: then someone can still type a name. */
    networks: async (passed: (part: number) => void = () => {}): Promise<Network[]> => {
      const all = new Map<string, Network>()
      await askSlowly('networks', NETWORKS_WITHIN, (answers) => {
        for (const network of answers.map(networkIn)) if (network) all.set(network.name, network)
        const count = answers.map((words) => words.match(/^networks (\d+)$/)?.[1]).findLast(Boolean)
        return count !== undefined && all.size >= Number(count) ? true : null
      }, passed)
      return [...all.values()].sort((a, b) => b.dbm - a.dbm)
    },
    /** Null when the screen does not take it. It is only written after `keep`. */
    set: async (settings: Partial<Link & Wifi>) => {
      const named = Object.entries({ wifi: settings.name, password: settings.password, server: settings.server, id: settings.id, key: settings.key })
      for (const [name, value] of named) {
        if (value !== undefined && !await ask(`set ${name}=${value}`, (answers) => answers.includes(`noted ${name}`) || null)) return null
      }
      return true
    },
    /** Joins with what was set, or else with what the screen has. Null means that it works. */
    join: async (passed: (part: number) => void = () => {}): Promise<Why | null> => {
      const tried = await askSlowly('try', TRIES_WITHIN, (answers) => answers.findLast((words) => /^tried /.test(words)) ?? null, passed)
      return tried?.startsWith('tried joined ') ? null : WHY[tried?.slice('tried '.length) ?? ''] ?? 'no-wifi'
    },
    keep: () => ask('keep', (answers) => answers.includes('kept') || (answers.some((words) => /^(wrong |failed$)/.test(words)) ? false : null)),
    /** Starts the screen, and reads its log until `find` finds something in it. */
    start,
    close: async () => {
      await reader.cancel().catch(() => {})
      await reading
      reader.releaseLock()
      await port.close().catch(() => {})
    },
  }
}
