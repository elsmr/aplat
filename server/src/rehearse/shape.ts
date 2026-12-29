import { domainOf, isIdField, isMomentField, isWord, sortOfText } from './words.ts'

/** Rounded outwards, so that it does not say what one answer had. */
export type Range = { least: number, most: number, digits: number }
/** In ms from the moment that it was asked, or from the start next to it. Also rounded. */
type Span = { from: number, to: number }
/**
 * What answers look like, never what was in them. Each part is there when it was seen, so a shape can be more than one thing.
 * This says more than a JSON Schema: how long lists are, how far dates are away, how often something is missing.
 */
export type Shape = {
  seen: number
  /** How often it was null. */
  none?: number
  truth?: { yes: number, no: number }
  number?: Range
  /** A number written as a text. */
  numeral?: Range
  /** By how it is written, with zeros for the digits, `s` or `ms` for a number. With a + in front it counts from the start next to it. */
  dates?: Readonly<Record<string, Span>>
  /** The few words that it can be. Null when there were too many to be that. */
  words?: readonly (string | number)[] | null
  /** Letters, by the sort of text. */
  texts?: Readonly<Record<string, Range>>
  /** `by` when the things in it are of several sorts, like the entities of Home Assistant. */
  list?: Range & { usual: number, falls: boolean, of: Shape | null, by: Readonly<Record<string, Shape>> }
  /** One that was seen less often than the whole is sometimes missing. */
  fields?: { seen: number, all: Readonly<Record<string, Shape>> }
  /** Names that are data, like days or ids, each with something alike behind it. */
  map?: Range & { usual: number, key: Shape, of: Shape }
  /** The same as this field of the input. */
  echo?: string
}
type Json = Readonly<Record<string, unknown>>

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const DEEPEST = 12
const MOST_ITEMS = 300
const MOST_FIELDS = 150
const MOST_WORDS = 12
const MOST_SORTS = 60

const DATE = /^\d{4}-\d\d-\d\d([T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/
export const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

const END = /^(end|until|finish|updated|modified)/i
const START = /^(start|begin|from$|created)/i
/** What an end counts from. */
export const startIn = (field: string, all: Json) => (END.test(field) ? Object.entries(all).find(([name]) => START.test(name))?.[1] : undefined)

/** The moment that a value says, or the first one in it. A day without a time starts here, not in Greenwich. */
export const momentIn = (value: unknown, field = ''): number | null => {
  if (typeof value === 'string' && DATE.test(value)) return new Date(value.length === 10 ? `${value}T00:00` : value).getTime() || null
  if (Number.isInteger(value) && Number(value) > 1e12 && Number(value) < 3e12) return Number(value)
  if (Number.isInteger(value) && Number(value) > 1e9 && Number(value) < 3e9 && isMomentField(field)) return Number(value) * 1000
  if (!isObject(value)) return null
  for (const [name, one] of Object.entries(value)) {
    const moment = momentIn(one, name)
    if (moment !== null) return moment
  }
  return null
}
const formOf = (value: unknown) => (typeof value === 'string' ? value.replace(/\d/g, '0') : Number(value) > 1e12 ? 'ms' : 's')

const round = (value: number, way: 'floor' | 'ceil', step: number) => Math[way](value / step) * step
const spanOf = (ms: number): Span => {
  const away = Math.abs(ms)
  const step = away < 2 * DAY ? 5 * MINUTE : away < 60 * DAY ? DAY : away < 400 * DAY ? 30 * DAY : 365 * DAY
  return { from: round(ms, 'floor', step), to: round(ms, 'ceil', step) }
}
const digitsOf = (value: number) => Math.min(String(value).split('.')[1]?.length ?? 0, 3)
/** 87 becomes 80 to 90, and 20.6 becomes 20 to 30. Below ten a whole number stays: it is a count or a choice. */
const rangeOf = (value: number, digits = digitsOf(value)): Range => {
  if (value === 0 || (Number.isInteger(value) && Math.abs(value) < 10)) return { least: value, most: value, digits }
  const isYear = Number.isInteger(value) && value >= 1900 && value < 2100
  const step = isYear ? 10 : 10 ** Math.floor(Math.log10(Math.abs(value)))
  const clean = (one: number) => Number(one.toPrecision(6))
  return { least: clean(round(value, 'floor', step)), most: clean(round(value, 'ceil', step)), digits }
}
const wider = (a: Range, b: Range): Range => ({ least: Math.min(a.least, b.least), most: Math.max(a.most, b.most), digits: Math.max(a.digits, b.digits) })

type Mergers = { [K in keyof Shape]-?: (a: NonNullable<Shape[K]>, b: NonNullable<Shape[K]>) => Shape[K] }
const both = <T>(a: Readonly<Record<string, T>>, b: Readonly<Record<string, T>>, join: (a: T, b: T) => T, most: number): Record<string, T> =>
  Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].slice(0, most).map((name) => [name, a[name] && b[name] ? join(a[name], b[name]) : a[name] ?? b[name]]))
/** Mostly what it was before, so that one strange answer does not count for much. */
const usually = (a: number, b: number) => Math.round((a * 3 + b) / 4)
const MERGERS: Mergers = {
  seen: (a, b) => a + b,
  none: (a, b) => a + b,
  truth: (a, b) => ({ yes: a.yes + b.yes, no: a.no + b.no }),
  number: wider,
  numeral: wider,
  dates: (a, b) => both(a, b, (one, other) => ({ from: Math.min(one.from, other.from), to: Math.max(one.to, other.to) }), 6),
  words: (a, b) => {
    const all = [...new Set([...a, ...b])]
    return all.length > MOST_WORDS ? null : all
  },
  texts: (a, b) => both(a, b, wider, 6),
  list: (a, b) => ({ ...wider(a, b), usual: usually(a.usual, b.usual), falls: b.falls, of: a.of && b.of ? merge(a.of, b.of) : a.of ?? b.of, by: both(a.by, b.by, merge, MOST_SORTS) }),
  fields: (a, b) => ({ seen: a.seen + b.seen, all: both(a.all, b.all, merge, MOST_FIELDS) }),
  map: (a, b) => ({ ...wider(a, b), usual: usually(a.usual, b.usual), key: merge(a.key, b.key), of: merge(a.of, b.of) }),
  echo: (_, b) => b,
}
export const merge = (a: Shape, b: Shape): Shape => {
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])] as (keyof Shape)[]
  return Object.fromEntries(names.map((name) => [name, a[name] === undefined ? b[name] : b[name] === undefined ? a[name] : a[name] === null || b[name] === null ? null : (MERGERS[name] as (a: unknown, b: unknown) => unknown)(a[name], b[name])])) as Shape
}
const mergeAll = (all: readonly Shape[]) => all.reduce(merge)

/** Of an entity what it is and what it measures, because a door and a temperature have little in common. */
export const sortOfItem = (item: unknown) => {
  const { entity_id: id, attributes } = Object(item)
  const domain = typeof id === 'string' ? domainOf(id) : null
  const type = Object(attributes).device_class
  return domain && `${domain} ${typeof type === 'string' && /^[a-z_0-9]+$/.test(type) ? type : ''}`
}

const isName = (key: string) => /^[A-Za-z_$][\w$-]{0,60}$/.test(key) && !domainOf(key)
const likeness = (value: unknown): string => (Array.isArray(value) ? 'list' : isObject(value) ? Object.keys(value).toSorted().join() : typeof value)
/**
 * Whether the names in it are data: when they cannot be names of fields, or when all behind them is alike and they start with a
 * capital or are many. When in doubt it is data, because it could be the names of people.
 */
const isMap = (value: Json) => {
  const keys = Object.keys(value)
  if (keys.filter(isName).length * 2 < keys.length) return true
  const isAlike = new Set(Object.values(value).map(likeness)).size === 1
  return isAlike && ((keys.length > 1 && keys.every((key) => /^[A-Z]/.test(key))) || (keys.length > 2 && isObject([Object.values(value)[0]].flat()[0])))
}

type About = { asked: ReadonlyMap<unknown, string>, now: number, field: string, parent: string, start: number | null, depth: number }

const learnText = (text: string, { asked, field, parent }: About): Partial<Shape> => {
  const sort = sortOfText(field, text)
  const echo = asked.get(text)
  if (echo && /^(entity|id|uuid|code)\b/.test(sort)) return { echo, texts: { [sort]: rangeOf(text.length) } }
  if (/^-?\d{1,12}(\.\d+)?$/.test(text) && !isIdField(field)) return { numeral: rangeOf(Number(text), digitsOf(Number(text))) }
  if (isWord(field, text, parent)) return { words: [text] }
  return { texts: { [sort]: rangeOf(text.length) } }
}
const learnAny = (value: unknown, about: About): Shape => {
  const { asked, now, field, start, depth } = about
  const one = { seen: 1 }
  const inside = (value: unknown, field: string, start: number | null = null) => learnAny(value, { asked, now, field, parent: about.field, start, depth: depth + 1 })
  if (value === null || value === undefined || depth > DEEPEST) return { ...one, none: 1 }
  if (typeof value === 'boolean') return { ...one, truth: { yes: Number(value), no: Number(!value) } }
  if (typeof value !== 'object') {
    const moment = momentIn(value, field)
    if (moment !== null) return { ...one, dates: { [`${start === null ? '' : '+'}${formOf(value)}`]: spanOf(moment - (start ?? now)) } }
    if (typeof value === 'string') return { ...one, ...learnText(value, about) }
    return isIdField(field) ? { ...one, ...(asked.has(value) && { echo: asked.get(value) }), texts: { number: rangeOf(1) } } : { ...one, number: rangeOf(Number(value)) }
  }
  if (Array.isArray(value)) {
    const some = value.slice(0, MOST_ITEMS)
    const sorts = some.map(sortOfItem)
    const isMixed = some.length > 0 && sorts.every(Boolean)
    const moments = some.map((item) => momentIn(item)).filter((moment) => moment !== null)
    return { ...one, list: {
      ...rangeOf(value.length), usual: value.length, falls: moments.length > 1 && moments[0] > moments.at(-1)!,
      of: some.length && !isMixed ? mergeAll(some.map((item) => inside(item, field))) : null,
      by: isMixed ? some.map((item, i) => ({ [sorts[i] as string]: inside(item, field) })).reduce((a, b) => both(a, b, merge, MOST_SORTS), {}) : {},
    } }
  }
  const all = Object.entries(value)
  if (all.length && isMap(value as Json)) {
    const some = all.slice(0, MOST_ITEMS)
    return { ...one, map: { ...rangeOf(all.length), usual: all.length, key: mergeAll(some.map(([key]) => inside(key, ''))), of: mergeAll(some.map(([, one]) => inside(one, field))) } }
  }
  const named = all.filter(([name]) => isName(name)).slice(0, MOST_FIELDS)
  return { ...one, fields: { seen: 1, all: Object.fromEntries(named.map(([name, one]) => [name, inside(one, name, start ?? momentIn(startIn(name, value as Json)))])) } }
}

const scalarsIn = (input: unknown): [unknown, string][] => Object.entries(Object(input)).flatMap(([name, value]) =>
  [value].flat().filter((one) => typeof one === 'string' || typeof one === 'number').map((one): [unknown, string] => [one, name]))
/** The shape of one real answer. */
export const learn = (answer: unknown, input: unknown = {}, now = Date.now()): Shape => learnAny(answer, { asked: new Map(scalarsIn(input)), now, field: '', parent: '', start: null, depth: 0 })

const TEXT = { least: 10, most: 30, digits: 0 }
const FORMATS: Readonly<Record<string, Partial<Shape>>> = {
  'date-time': { dates: { '0000-00-00T00:00:00Z': { from: -DAY, to: 6 * DAY } } }, date: { dates: { '0000-00-00': { from: -DAY, to: 6 * DAY } } },
  time: { texts: { time: TEXT } }, email: { texts: { mail: TEXT } }, uuid: { texts: { uuid: TEXT } }, uri: { texts: { address: TEXT } },
}
/** What a JSON Schema says, for an answer that nobody saw yet. */
export const fromSchema = (schema: unknown, root: Json = Object(schema), field = '', depth = 0): Shape => {
  const { $ref: ref, type, enum: values, const: only, format, properties, required = [], items, additionalProperties: more, minimum, maximum, minItems, maxItems, minLength, maxLength, anyOf, oneOf, allOf } = Object(schema)
  const inside = (one: unknown, name = field) => fromSchema(one, root, name, depth + 1)
  const one = { seen: 1 }
  if (depth > DEEPEST) return { ...one, none: 1 }
  if (typeof ref === 'string') return inside(ref.replace(/^#\/?/, '').split('/').filter(Boolean).reduce((at, name) => Object(at)[name.replaceAll('~1', '/').replaceAll('~0', '~')], root as unknown))
  const choices = anyOf ?? oneOf
  if (Array.isArray(choices) && choices.length) return mergeAll(choices.map((one) => inside(one)))
  if (Array.isArray(allOf) && allOf.length) return mergeAll(allOf.map((one) => inside(one)))
  const known = values ?? (only === undefined ? null : [only])
  if (Array.isArray(known)) {
    const words = known.filter((one) => typeof one === 'string' || typeof one === 'number')
    return { ...one, ...(words.length ? { words } : { truth: { yes: 1, no: 1 } }), ...(known.includes(null) && { none: 0.2 }) }
  }
  if (Array.isArray(type)) return mergeAll(type.map((one) => (one === 'null' ? { seen: 0.2, none: 0.2 } : inside({ ...schema as Json, type: one }))))
  if (type === 'null') return { ...one, none: 1 }
  if (type === 'boolean') return { ...one, truth: { yes: 1, no: 1 } }
  if (type === 'integer' || type === 'number') return isIdField(field) ? { ...one, texts: { number: TEXT } } : { ...one, number: { least: minimum ?? 0, most: maximum ?? Math.max(100, minimum ?? 0), digits: type === 'integer' ? 0 : 1 } }
  if (type === 'array' || items) {
    const least = minItems ?? 1
    return { ...one, list: { least, most: maxItems ?? Math.max(8, least), digits: 0, usual: Math.max(least, Math.min(5, maxItems ?? 5)), falls: false, of: inside(items), by: {} } }
  }
  if (type === 'object' || properties) {
    const all = Object.entries(Object(properties))
    if (!all.length && isObject(more)) return { ...one, map: { least: 1, most: 5, digits: 0, usual: 3, key: { seen: 1, texts: { words: TEXT } }, of: inside(more) } }
    return { ...one, fields: { seen: 1, all: Object.fromEntries(all.map(([name, one]) => [name, { ...inside(one, name), seen: required.includes(name) ? 1 : 0.7 }])) } }
  }
  if (FORMATS[format]) return { ...one, ...FORMATS[format] }
  if (type !== undefined && type !== 'string') return { ...one, none: 1 }
  if (isMomentField(field)) return { ...one, ...FORMATS['date-time'] }
  return { ...one, texts: { [isIdField(field) ? 'id 12' : 'words']: { ...TEXT, least: minLength ?? TEXT.least, most: maxLength ?? Math.max(TEXT.most, minLength ?? 0) } } }
}
