import { isText } from '@elsmr/aplat-dashboard/package'
import type { Files } from '@elsmr/aplat-dashboard/package'
import type { Found } from '../api.ts'

const HOMES = 'local|lan|home|internal|fritz\\.box|home\\.arpa|nabu\\.casa|duckdns\\.org|ts\\.net'
/** The part in brackets is what was found, else all of it. */
const RULES: readonly (readonly [rule: RegExp, what: Found['what']])[] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY/g, 'key'],
  [/\beyJ[\w-]{10,}\.[\w-]{10,}/g, 'key'],
  [/\b(?:gh[opsur]_|github_pat_|sk-|xox[abpr]-|AKIA|AIza|glpat-)[\w-]{10,}/g, 'key'],
  [/\bBearer\s+([\w.~+/-]{12,})/gi, 'key'],
  [/(?<![\w-])[0-9a-f]{32,}(?![\w-])/gi, 'key'],
  [/(?<![\w/+-])(?=[\w-]*\d)(?=[\w-]*[a-z])(?=[\w-]*[A-Z])[\w-]{32,}(?![\w/+-])/g, 'key'],
  [/\b[\w.+-]+@(?!example\.)[\w-]+(?:\.[\w-]+)+/g, 'mail'],
  [/(?<![\d.])(?:(?:10|127)\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254)(?:\.\d{1,3}){2}(?![\d.])|(?<=\/\/|['"`@])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/g, 'computer'],
  [new RegExp(`(?<=\\/\\/|['"@])[\\w-]+(?:\\.[\\w-]+)*\\.(?:${HOMES})(?=[:/'"\`\\s]|$)`, 'gi'), 'computer'],
  [/\blocalhost:\d+/g, 'computer'],
  [/(?<![0-9a-f:])(?:[0-9a-f]{2}:){5}[0-9a-f]{2}(?![0-9a-f:])/gi, 'computer'],
]
/** A picture in the page is no key, however long. */
const PICTURE = /data:[\w/+.-]+;base64,[\w+/=]+/g
const isKept = (text: string, secret: string) => secret.length > 7 && text.includes(secret)

/** Keys, mail addresses and addresses of computers in the texts of a dashboard. `secrets` are those of the apps here. A key is not given back whole. */
export const secretsOf = (files: Files, secrets: readonly string[]): Found[] => [...files].filter(([path]) => isText(path)).flatMap(([path, bytes]) => bytes.toString().split('\n').flatMap((all, i) => {
  const line = all.replace(PICTURE, '')
  const own = secrets.filter((one) => isKept(line, one)).map((text) => [text, 'key'] as const)
  const others = RULES.flatMap(([rule, what]) => [...line.matchAll(rule)].map(([text, inside]) => [inside ?? text, what] as const))
  return [...own, ...others].map(([text, what]) => ({ path, line: i + 1, text: what === 'key' ? `${text.slice(0, 4)}...` : text, what }))
})).filter((one, i, every) => every.findIndex((other) => other.path === one.path && other.text === one.text) === i)

const textsOf = (value: unknown): string[] => (typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsOf) : typeof value === 'string' ? [value] : [])
/** An address with a path of its own can be as good as a key, like that of a calendar. */
const addressIn = ({ href, hostname, pathname }: URL, isPublic: (host: string) => boolean) => [...(isPublic(hostname) ? [] : [hostname]), ...(pathname.length > 20 ? [href, pathname] : [])]
/** What an app of ours is reached with. The address of one that everybody uses says nothing. */
export const secretsIn = (access: unknown, isPublic: (host: string) => boolean): string[] => Object.entries(Object(access)).flatMap(([name, value]) => (name === 'send' ? [] : textsOf(value)))
  .flatMap((text) => (URL.canParse(text) && /^(https?|webcal):/.test(text) ? addressIn(new URL(text), isPublic) : [text])).filter((text) => text.length > 7)
