import { randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { BlockList, isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'

/** Where a screen reaches Aplat. It speaks plain http to a number and a port, and asks the router for a name. */
export type Reach = { /** Null when nobody knows, and then the person has to say it. */ address: string | null, /** Aplat found itself there. */ isProven: boolean }

const LIKE = 'like 192.168.0.5:4180'
/** Of a name in the settings of a screen. */
const LONGEST = 64
const MOST_FOR_KNOCK = 1500
const AT_HOME = new BlockList()
for (const [start, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const) AT_HOME.addSubnet(start, bits)
const isAtHome = (address: string) => { const [host] = address.split(':'); return isIPv4(host) && AT_HOME.check(host) }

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

/** What a browser has in its bar can be a name, or a proxy with another port. `numbers` are those of its name. */
export const guessesFrom = (page: URL | null, numbers: readonly string[], port: number): string[] => {
  const ports = page?.protocol === 'http:' ? [Number(page.port || 80), port] : [port]
  return [...new Set(numbers.flatMap((number) => ports.map((one) => `${number}:${one}`)))].filter(isAtHome)
}

type Parts = {
  port: number
  /** What somebody set by hand. Nothing else counts then. */
  fixed: string | undefined
  /** The numbers of this computer, and none where those mean nothing in the home, as in a container. */
  own: () => readonly string[]
  numbersOf: (name: string) => Promise<readonly string[]>
  /** Whether this Aplat answers there. */
  knock: (address: string) => Promise<boolean>
}
export const openReach = ({ port, fixed, own, numbersOf, knock }: Parts) => {
  let used: string | null = null
  const best = async (from: string | null): Promise<Reach> => {
    if (fixed) return { address: readAddress(fixed, port), isProven: true }
    const page = from !== null && URL.canParse(from) ? new URL(from) : null
    const isNumber = page !== null && isIPv4(page.hostname)
    const seen = guessesFrom(page, page ? (isNumber ? [page.hostname] : await numbersOf(page.hostname)) : [], port)
    const all = [...new Set([...(used ? [used] : []), ...seen, ...own().map((one) => `${one}:${port}`).filter(isAtHome)])]
    const answers = await Promise.all(all.map(knock))
    const proven = all.find((_, i) => answers[i])
    // A router can keep a computer from reaching itself. What this browser reached is right all the same.
    return { address: proven ?? (isNumber && page.protocol === 'http:' ? seen[0] : used) ?? null, isProven: proven !== undefined }
  }
  return {
    /** The header `host` of a screen that proved who it is. `usual` is the port when it says none: our own software leaves it out, others mean 80. */
    heard: (host: string | undefined, usual = port) => {
      const address = host && (host.includes(':') ? host : `${host}:${usual}`)
      if (address && isAtHome(address)) used = address
    },
    /** `from` is the address in the browser, `typed` what someone wants instead. */
    tell: async (from: string | null, typed: string | null): Promise<Reach> => {
      if (typed === null) return best(from)
      const address = readAddress(typed, port)
      return { address, isProven: await knock(address) }
    },
  }
}

export const ownNumbers = () => (process.env.APLAT_CONTAINER ? [] : Object.values(networkInterfaces()).flatMap((all) => all ?? []).filter(({ family, internal }) => family === 'IPv4' && !internal).map(({ address }) => address))
/** A name that nobody knows can take five seconds. */
export const numbersOf = async (name: string) =>
  (await Promise.race([lookup(name, { all: true, family: 4 }), wait(MOST_FOR_KNOCK, [])]).catch(() => [])).map(({ address }) => address)

const HERE = 'This is Aplat'
/** Aplat knocks at an address with a word that only it knows, and hears whether that comes out here. */
export const openKnocker = () => {
  let words: readonly string[] = []
  return {
    knock: async (address: string) => {
      const word = randomUUID()
      words = [...words, word]
      try {
        const answer = await fetch(`http://${address}/reach/${word}`, { redirect: 'manual', signal: AbortSignal.timeout(MOST_FOR_KNOCK) })
        return answer.ok && await answer.text() === HERE
      } catch {
        return false
      } finally {
        words = words.filter((one) => one !== word)
      }
    },
    /** Null for any other address. */
    answer: (path: string | undefined) => (words.some((word) => path === `/reach/${word}`) ? HERE : null),
  }
}
