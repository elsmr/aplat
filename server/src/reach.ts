import { randomUUID } from 'node:crypto'
import { createSocket } from 'node:dgram'
import { lookup } from 'node:dns/promises'
import { BlockList, isIP, isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'

/** Where a screen reaches Aplat. It speaks plain http to a number and a port, and asks the router for a name. */
export type Reach = { /** Null when nobody knows, and then the person has to say it. */ address: string | null, /** Aplat found itself there. */ isProven: boolean, /** More where it did: a computer can have several, and some only count in itself or in a VPN. */ others: readonly string[] }

const LIKE = 'like 192.168.0.5:4180'
/** Of a name in the settings of a screen. */
const LONGEST = 64
const MOST_FOR_KNOCK = 1500
const AT_HOME = new BlockList()
for (const [start, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const) AT_HOME.addSubnet(start, bits)
const isAtHome = (address: string) => { const [host] = address.split(':'); return isIPv4(host) && AT_HOME.check(host) }
const IN_HERE = new BlockList()
IN_HERE.addSubnet('127.0.0.0', 8)
IN_HERE.addAddress('::1', 'ipv6')
for (const [start, bits] of [['fc00::', 7], ['fe80::', 10]] as const) IN_HERE.addSubnet(start, bits, 'ipv6')
/** Who has this number is at home, or in this computer. No number of the internet is one of these. */
export const isHomeNumber = (number: string) => { const kind = isIPv4(number) ? 'ipv4' : 'ipv6'; return isIP(number) !== 0 && (AT_HOME.check(number, kind) || IN_HERE.check(number, kind)) }

/** What someone typed, as a screen needs it. Says why when no screen can ever find Aplat there. Without a port it is that of Aplat. */
export const readAddress = (typed: string, port: number): string => {
  const text = typed.trim().toLowerCase()
  if (text.startsWith('https://')) throw new Error(`A screen cannot use https. Give the number and the port of Aplat itself, ${LIKE}.`)
  const [, host, given] = text.match(/^(?:http:\/\/)?([a-z0-9._-]+)(?::(\d{1,5}))?\/?$/) ?? []
  if (!host || host.length > LONGEST || (/^[\d.]+$/.test(host) && !isIPv4(host))) throw new Error(`Give a number and a port, ${LIKE}.`)
  if (/^(127|0)\./.test(host) || host === 'localhost' || host.endsWith('.localhost')) throw new Error(`At ${host} a screen only finds itself. Give the number that Aplat has in your home, ${LIKE}.`)
  if (host.endsWith('.local')) throw new Error(`A screen cannot find names that end in .local. Give the number, ${LIKE}.`)
  const wanted = given === undefined ? port : Number(given)
  if (wanted < 1 || wanted > 65535) throw new Error('A port is a number from 1 to 65535.')
  return `${host}:${wanted}`
}

/** What a browser has in its bar can be a name, or a proxy with another port, so the port of Aplat itself goes first. `numbers` are those of its name. */
const guessesFrom = (page: URL, numbers: readonly string[], port: number) => {
  const ports = page.protocol === 'http:' ? [port, Number(page.port || 80)] : [port]
  return numbers.flatMap((number) => ports.map((one) => `${number}:${one}`))
}

type Parts = {
  port: number
  /** What somebody set by hand. Nothing else counts then. */
  fixed: string | undefined
  /** The numbers of this computer, the one with which it goes out first. */
  own: () => Promise<readonly string[]>
  /** Then those numbers mean nothing in the home. */
  isContainer: boolean
  numbersOf: (name: string) => Promise<readonly string[]>
  /** Whether this Aplat answers there. */
  knock: (address: string) => Promise<boolean>
}
export const openReach = ({ port, fixed, own, isContainer, numbersOf, knock }: Parts) => {
  let used: { address: string, isWhole: boolean } | null = null
  const best = async (from: string | null): Promise<Reach> => {
    const page = from !== null && URL.canParse(from) ? new URL(from) : null
    const isNumber = page !== null && isIPv4(page.hostname)
    const [mine, named] = await Promise.all([own(), !page ? [] : isNumber ? [page.hostname] : numbersOf(page.hostname)])
    const all = [used?.address, ...(isContainer ? [] : mine.map((one) => `${one}:${port}`)), ...(page ? guessesFrom(page, named, port) : [])]
      .filter((one) => one !== undefined).filter(isAtHome).filter((one) => !isContainer || !mine.includes(one.split(':')[0]))
    const places = [...new Set(all)]
    const answers = await Promise.all(places.map(knock))
    const [proven, ...others] = places.filter((_, i) => answers[i])
    if (proven) return { address: proven, isProven: true, others }
    // A router can keep a computer from reaching itself. What this browser or a screen reached is right all the same.
    const seen = isNumber && page.protocol === 'http:' ? `${page.hostname}:${page.port || 80}` : null
    return { address: seen && isAtHome(seen) ? seen : used?.isWhole ? used.address : null, isProven: false, others: [] }
  }
  return {
    /** The header `host` of a screen that proved who it is. Our own software leaves out the port, and then it is only a guess. Others mean 80. */
    heard: (host: string | undefined, usual?: number) => {
      if (!host) return
      const isWhole = usual !== undefined || host.includes(':')
      const address = host.includes(':') ? host : `${host}:${usual ?? port}`
      if (isAtHome(address) && (isWhole || used?.address.split(':')[0] !== host)) used = { address, isWhole }
    },
    /** `from` is the address in the browser, `typed` what someone wants instead. */
    tell: async (from: string | null, typed: string | null): Promise<Reach> => {
      const said = typed ?? fixed
      if (!said) return typed === null ? best(from) : { address: readAddress(typed, port), isProven: false, others: [] }
      const address = readAddress(said, port)
      return { address, isProven: await knock(address), others: [] }
    },
  }
}

export const isContainer = Boolean(process.env.APLAT_CONTAINER)
/** The number with which this computer goes out. Nothing is sent for that: it only asks the system for the way to an address that nobody has. */
const outgoing = () => new Promise<string | null>((resolve) => {
  const socket = createSocket('udp4')
  const end = (number: string | null) => { socket.close(); resolve(number) }
  socket.once('error', () => end(null))
  socket.connect(9, '192.0.2.1', () => end(socket.address().address))
})
export const ownNumbers = async () => {
  const all = Object.values(networkInterfaces()).flatMap((some) => some ?? []).filter(({ family, internal }) => family === 'IPv4' && !internal).map(({ address }) => address)
  const first = await outgoing()
  return [...all.filter((one) => one === first), ...all.filter((one) => one !== first)]
}
/** A name that nobody knows can take five seconds. */
export const numbersOf = async (name: string) =>
  (await Promise.race([lookup(name, { all: true, family: 4 }), wait(MOST_FOR_KNOCK, [])]).catch(() => [])).map(({ address }) => address)

/** Aplat knocks at an address with a word that only it knows, and hears whether that comes out here. What the other side answers says nothing. */
export const openKnocker = () => {
  let words: ReadonlyMap<string, boolean> = new Map()
  return {
    knock: async (address: string) => {
      const word = randomUUID()
      words = new Map([...words, [word, false]])
      try {
        await (await fetch(`http://${address}/reach/${word}`, { redirect: 'manual', signal: AbortSignal.timeout(MOST_FOR_KNOCK) })).body?.cancel()
      } catch {
        // Then nobody is there, and the word was not heard.
      }
      const isHeard = words.get(word) === true
      words = new Map([...words].filter(([one]) => one !== word))
      return isHeard
    },
    /** Whether this was one of our words. */
    hear: (path: string | undefined) => {
      const word = path?.match(/^\/reach\/([0-9a-f-]{36})$/)?.[1]
      if (!word || !words.has(word)) return false
      words = new Map([...words, [word, true]])
      return true
    },
  }
}
