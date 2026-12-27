import { usualOf } from '../dashboards/dashboard.ts'
import type { Chosen, Dashboard } from '../dashboards/dashboard.ts'
import { isText } from './package.ts'
import type { Files } from './package.ts'

/** What is only of this home. `secrets` are keys and addresses of its apps, `names` those of people and calendars, `answers` what its apps say now. */
export type Known = { secrets: readonly string[], ids: readonly string[], names: readonly string[], answers: ReadonlySet<string> }
/** Something that may not go like this. A key or an address never can. The rest can when the maker says that it is fine. */
export type Found = { path: string, line: number, text: string, why: string, canStay: boolean }

const DOMAINS = 'alarm_control_panel|automation|binary_sensor|button|calendar|camera|climate|cover|device_tracker|fan|input_boolean|input_number|input_select|light|lock|media_player|number|person|remote|scene|script|select|sensor|switch|todo|vacuum|weather|zone'
const ID = 'is the id of something in one home. Make it a choice'
const OURS = 'is the id of something in your home. Make it a choice, or take another example'
/** What a photo can have in it besides the picture: where and when it was taken, and with what. */
const PHOTO = /exif|xmpmeta|ns\.adobe\.com\/xap/i
const PICTURE = /data:[\w/+.-]+;base64,([\w+/=]+)/g
const KEY = 'is a key'
const ADDRESS = 'is an address'
const AT_HOME = 'local|lan|home|internal|fritz\\.box|home\\.arpa|nabu\\.casa|duckdns\\.org|ts\\.net'
/** The part in brackets is what was found, else all of it. */
const RULES: readonly (readonly [rule: RegExp, why: string, canStay: boolean])[] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY/g, KEY, false],
  [/\beyJ[\w-]{10,}\.[\w-]{10,}/g, KEY, false],
  [/\b(?:gh[opsur]_|github_pat_|sk-|xox[abpr]-|AKIA|AIza|glpat-)[\w-]{10,}/g, KEY, false],
  [/\bBearer\s+([\w.~+/-]{12,})/gi, KEY, false],
  [/(?<![\w-])[0-9a-f]{32,}(?![\w-])/gi, KEY, false],
  [/(?<![\w/+-])(?=[\w-]*\d)(?=[\w-]*[a-z])(?=[\w-]*[A-Z])[\w-]{32,}(?![\w/+-])/g, KEY, false],
  [/\b[\w.+-]+@(?!example\.)[\w-]+(?:\.[\w-]+)+/g, ADDRESS, false],
  [/(?<![\d.])(?:(?:10|127)\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254)(?:\.\d{1,3}){2}(?![\d.])|(?<=\/\/|['"`@])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/g, ADDRESS, false],
  [new RegExp(`(?<=\\/\\/|['"@])[\\w-]+(?:\\.[\\w-]+)*\\.(?:${AT_HOME})(?=[:/'"\`\\s]|$)`, 'gi'), ADDRESS, false],
  [/\blocalhost:\d+/g, ADDRESS, false],
  [/(?<![0-9a-f:])(?:[0-9a-f]{2}:){5}[0-9a-f]{2}(?![0-9a-f:])/gi, ADDRESS, false],
  [/(?:\/Users|\/home)\/[\w.-]+/g, ADDRESS, false],
  [/\b(?:lat|lng|lon)(?:itude|gitude)?\b["']?\s*[:=]\s*["']?(-?\d{1,3}\.\d+)/gi, 'says where a home is. Make it a choice', true],
  [/(?<![\w.])\+\d{2}[\d ]{8,14}\d/g, 'looks like a phone number', true],
  [/(?<![\w-])[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![\w-])/gi, ID, true],
  [new RegExp(`(?<=(['"\`]))(?:${DOMAINS})\\.[a-z0-9_]+(?=\\1)`, 'g'), ID, true],
]

const EDGE = '[\\p{L}\\p{N}_]'
/** As a whole word, not as a part of another one. */
const wordsIn = (words: readonly string[]) => new RegExp(`(?<!${EDGE})(?:${words.toSorted((a, b) => b.length - a.length).map((one) => RegExp.escape(one)).join('|')})(?!${EDGE})`, 'gu')

/** All texts in a value, with the names of its fields. */
export const textsIn = (value: unknown): string[] => (typeof value === 'string' ? [value]
  : typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([name, one]) => [...(Array.isArray(value) ? [] : [name]), ...textsIn(one)]) : [])

/** What an app of ours is reached with. The address of one that everybody uses says nothing. */
export const secretsIn = (access: unknown, isPublic: (host: string) => boolean): string[] => Object.entries(Object(access)).flatMap(([name, value]) => (name === 'send' ? [] : textsOf(value)))
  .flatMap((text) => (URL.canParse(text) && /^(https?|webcal):/.test(text) ? addressIn(new URL(text), isPublic) : [text])).filter((text) => text.length > 7)
/** An address with a path of its own can be as good as a key, like that of a calendar. */
const addressIn = ({ href, hostname, pathname }: URL, isPublic: (host: string) => boolean) => [...(isPublic(hostname) ? [] : [hostname]), ...(pathname.length > 20 ? [href, pathname] : [])]
const textsOf = (value: unknown): string[] => (typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsOf) : typeof value === 'string' ? [value] : [])

/** Puts other words in the place of these, all at once, so that none is replaced twice. */
export const swap = (text: string, words: ReadonlyMap<string, string>) => (words.size ? text.replace(wordsIn([...words.keys()]), (one) => words.get(one)!) : text)
const inJson = (text: string) => JSON.stringify(text).slice(1, -1)

/** From what was chosen to what is made up, one next to the other. Turned around, from the example to a choice. */
const pairsOf = (choices: Dashboard['choices'], chosen: Chosen, isBack: boolean) => new Map(Object.entries(chosen).flatMap(([name, value]) => {
  if (!('example' in choices[name])) return []
  const [from, to] = [value, usualOf(choices[name])].map((one) => [one].flat().flatMap((each) => (typeof each === 'string' ? [each] : [each.id, each.name])))
  const [old, next] = isBack ? [to, from] : [from, to]
  return old.flatMap((one, i) => (next[i] === undefined || one === next[i] ? [] : [[inJson(one), inJson(next[i])] as const]))
}))
/** The examples of the maker with those of the choices, or the examples of a file with what someone chose. */
export const swapChosen = (sample: string, choices: Dashboard['choices'], chosen: Chosen, isBack = false) => swap(sample, pairsOf(choices, chosen, isBack))

const photo = (path: string, line: number): Found => ({ path, line, text: path, why: 'has a photo that can say where and when it was taken. Save it again without that', canStay: true })

/** What may still be of this home, in the order of the files. The text of a key is not given back. */
export const findPrivate = (files: Files, { choices, needs }: Dashboard, { secrets, ids, names, answers }: Known, keep: readonly string[]): Found[] => {
  const examples = new Set([...Object.values(choices).flatMap((one) => ('example' in one ? textsIn(one.example) : [])), ...Object.keys(needs)])
  const known: typeof RULES = [
    ...(secrets.length ? [[wordsIn(secrets), 'is a key or an address of an app of yours', false] as const] : []),
    ...(ids.length ? [[wordsIn(ids), OURS, true] as const] : []),
    ...(names.length ? [[wordsIn(names), 'is the name of someone or something in your home', true] as const] : []),
  ]
  const inLine = (path: string, line: string, i: number): Found[] => {
    /** A picture in the page is no key, however long. */
    const text = line.replace(PICTURE, '')
    const photos = [...line.matchAll(PICTURE)].filter(([, bytes]) => PHOTO.test(Buffer.from(bytes, 'base64').toString('latin1'))).map(() => photo(path, i + 1))
    /** The ids of examples are made up, only those of this home may not be among them. */
    const rules = path === 'sample.json' ? RULES.filter(([, why]) => why !== ID) : RULES
    const isOurs = (why: string) => known.some(([, one]) => one === why)
    return [...photos, ...[...known, ...rules].flatMap(([rule, why, canStay]) => [...text.matchAll(rule)].filter(([all]) => isOurs(why) || !examples.has(all)).map((found) => {
      const [all] = found
      const said = canStay ? all : all.includes('@') || why === ADDRESS ? all : `${all.slice(0, 4)}...`
      return { path, line: i + 1, text: said, why, canStay }
    }))]
  }
  const said = textsIn(Object(parse(files.get('sample.json')))).filter((text) => text.length > 3 && /\s|\p{Lu}/u.test(text) && !/^\d{4}-\d\d/.test(text) && answers.has(text))
  const all = [...files].flatMap(([path, bytes]): Found[] => {
    const inside = isText(path) ? bytes.toString().split('\n').flatMap((line, i) => inLine(path, line, i)) : PHOTO.test(bytes.toString('latin1')) ? [photo(path, 0)] : []
    return [...inLine(path, path, -1), ...inside]
  })
  return [...all, ...said.map((text) => ({ path: 'sample.json', line: 0, text, why: 'is what an app of yours says now', canStay: true }))]
    .filter(({ text, canStay }) => !canStay || !keep.includes(text))
    .filter(({ path, text }, i, every) => every.findIndex((one) => one.path === path && one.text === text) === i)
}
const parse = (bytes: Buffer | undefined) => {
  try {
    return JSON.parse(String(bytes))
  } catch {
    return {}
  }
}
