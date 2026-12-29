import { createHash } from 'node:crypto'
import { isObject, momentIn, sortOfItem, startIn } from './shape.ts'
import type { Range, Shape } from './shape.ts'
import type { State } from './ways.ts'
import { isIdField, isMomentField, isWord, lengthen, phrase, sortOfText } from './words.ts'

type Json = Readonly<Record<string, unknown>>
/** `topic` is where the answer comes from. The same seed gives the same answer. */
export type Making = { input: unknown, now: number, seed: string, topic: string, state: State }

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const MANY = 30
/** From here on a list is more like a line in a chart, so what is next to each other is alike. */
const LINE = 9
const ASLEEP = 8
const ORDER = /(order|position|index|rank|sequence)$/i
const TOTAL = /^(total|count)(_?count)?$/i

const hash = (...parts: readonly unknown[]) => createHash('sha1').update(parts.join('\n')).digest()
/** From 0 to 1, always the same for the same parts. */
const chance = (...parts: readonly unknown[]) => hash(...parts).readUInt32BE() / 2 ** 32
const pick = <T>(all: readonly T[], at: number) => all[Math.min(Math.floor(at * all.length), all.length - 1)]

/** One with the same digits as `form`, like 0000-00-00T00:00:00Z. */
const written = (moment: number, form: string) => {
  if (form === 'ms') return moment
  if (form === 's') return Math.round(moment / 1000)
  const [, core, zone] = form.match(/^(.*?)(Z|[+-]00:?00)?$/)!
  const minutes = -new Date(moment).getTimezoneOffset()
  const text = new Date(zone === 'Z' ? moment : moment + minutes * MINUTE).toISOString().replace('Z', '').padEnd(core.length, '0').slice(0, core.length)
  const pair = (value: number) => String(value).padStart(2, '0')
  const away = `${minutes < 0 ? '-' : '+'}${pair(Math.floor(Math.abs(minutes) / 60))}${zone?.includes(':') ? ':' : ''}${pair(Math.abs(minutes) % 60)}`
  return `${core[10] === ' ' ? text.replace('T', ' ') : text}${zone === 'Z' ? 'Z' : zone ? away : ''}`
}

/** Calls an entity like its id, because a page often shows the one and asks for the other. */
const named = (item: unknown): unknown => {
  const { entity_id: id, attributes } = Object(item)
  if (typeof id !== 'string' || typeof Object(attributes).friendly_name !== 'string') return item
  const name = id.split('.')[1].replaceAll('_', ' ')
  return { ...Object(item), attributes: { ...attributes, friendly_name: name.charAt(0).toUpperCase() + name.slice(1) } }
}

/** Hills under a sun, so that it is clear that this is not a photo of someone. */
const picture = (turn: number) => {
  const sun = 60 + turn % 5 * 50
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 320 240"><path fill="#ddd" d="M0 0h320v240H0z"/><circle cx="${sun}" cy="70" r="28" fill="#fff"/><path fill="#999" d="M0 170 90 90l80 70 60-50 90 70v60H0z"/><path fill="#444" d="M0 200q90-40 170 0t150-10v50H0z"/></svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

/** `path` is where it stands in the answer, `place` how far down its list from 0 to 1, `line` how long that list is. */
type At = { path: string, field: string, around: string, index: number, place: number, line: number, start: number | null }

export const make = (shape: Shape, how: Making): unknown => {
  const { input, now, seed, topic, state } = how
  const asked = Object(input) as Json
  const by = (at: At, what: string) => chance(seed, topic, at.path, what)

  const number = ({ least, most, digits }: Range, at: At) => {
    if (at.line > 1 && digits === 0 && ORDER.test(at.field)) return Math.min(least, 1) + at.index % 100
    const share = at.line >= LINE ? 0.5 - 0.45 * Math.cos((at.place + chance(seed, topic, at.field)) * 2 * Math.PI) + 0.05 * by(at, 'number') : by(at, 'number')
    return Number((least + (most - least) * share).toFixed(digits))
  }
  const text = (sort: string, letters: Range, at: At): string | number => {
    const [kind, form = ''] = sort.split(' ')
    const digest = hash(seed, at.field, at.index)
    const turn = hash(seed, at.field).readUInt16BE() + at.index % 100 + Math.floor(at.index / 100) * 3
    const words = () => (/time_?zone$/i.test(at.field) ? 'Europe/Berlin' : phrase(`${topic} ${at.around} ${at.field}`, letters, turn))
    const plain = () => phrase(`${topic} ${at.around}`, { least: 0, most: 20 }, turn).toLowerCase().replace(/[^a-z0-9]+/g, '_')
    const makers: Readonly<Record<string, () => string | number>> = {
      number: () => 101 + at.index,
      uuid: () => digest.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5'),
      id: () => digest.toString('hex').repeat(4).slice(0, Number(form) || 12),
      code: () => form.replace(/0+/g, (run, i) => String(digest.readUInt32BE(i) % 10 ** run.length).padStart(run.length, '0')),
      entity: () => `${form}.${plain()}`,
      file: () => `${plain()}.${form}`,
      picture: () => picture(turn),
      address: () => `https://example.com/${plain()}`,
      path: () => `/made-up/${plain()}`,
      mail: () => `${phrase('person', { least: 0, most: 20 }, turn).toLowerCase()}@example.com`,
      time: () => written(now + Math.round((at.place * 600 + by(at, 'time') * 30) / 5) * 5 * MINUTE, '0000-00-00T00:00').toString().slice(11),
      colour: () => '#777777',
      phone: () => '+49 30 5550100',
      lines: () => `${words()}\n${phrase(`${topic} text`, letters, turn + 1)}`,
    }
    return (makers[kind] ?? words)()
  }
  const date = (all: NonNullable<Shape['dates']>, at: At) => {
    const forms = Object.keys(all).toSorted()
    const mine = forms.filter((form) => form.startsWith('+') === (at.start !== null))
    const form = pick(mine.length ? mine : forms, chance(seed, topic, at.path.replace(/\/[^/]*$/, '')))
    const { from, to } = all[form]
    const share = at.line > 1 ? at.place : by(at, 'date')
    const moment = (form.startsWith('+') ? at.start ?? now : now) + from + (to - from) * share
    const isSpread = at.start === null && at.line < LINE && to - from > 2 * DAY
    const awake = isSpread ? new Date(moment).setHours(ASLEEP + Math.floor(by(at, 'hour') * 12), 0) : moment
    const step = at.line >= LINE && (to - from) / at.line > 45 * MINUTE ? 60 * MINUTE : 5 * MINUTE
    return written(Math.floor(awake / step) * step, form.replace('+', ''))
  }
  const countOf = ({ usual, most }: { usual: number, most: number }) => (state === 'empty' ? 0 : state === 'many' ? Math.max(MANY, most) : usual)

  const list = ({ of, by: sorts, falls, ...size }: NonNullable<Shape['list']>, at: At) => {
    /** `given` is a field that the input decides. */
    const inside = (shape: Shape, i: number, count: number, given?: readonly [string, unknown]) =>
      one(given ? { ...shape, fields: { ...shape.fields!, all: { ...shape.fields!.all, [given[0]]: { seen: Infinity, words: [given[1] as string] } } } } : shape, { ...at, path: `${at.path}/${i}`, index: at.index * 100 + i, place: (falls ? count - i - 0.5 : i + 0.5) / count, line: count })
    if (Object.keys(sorts).length) {
      const names = Object.keys(sorts).filter((sort) => asked.kind === undefined || sort.startsWith(`${asked.kind} `))
      /** An entity that is asked for by name, with the shape of those most like it. */
      const like = (id: string) => {
        const domain = names.filter((sort) => sort.startsWith(`${id.split('.')[0]} `))
        return domain.find((sort) => sort.split(' ')[1] && id.includes(sort.split(' ')[1])) ?? domain.find((sort) => sort.endsWith(' ')) ?? domain[0]
      }
      const ids = [asked.ids ?? []].flat().map(String)
      const wanted = ids.length ? ids.flatMap((id) => (like(id) ? [[like(id), id]] : [])) : Array.from({ length: Math.min(countOf(size), Math.max(MANY, names.length)) }, (_, i) => [names[i % names.length]])
      return state === 'empty' || !names.length ? [] : wanted.map(([sort, id], i) => named(inside(sorts[sort], i, wanted.length, id ? ['entity_id', id] : undefined)))
    }
    if (!of) return []
    const [name, field] = Object.entries(of.fields?.all ?? {}).find(([, field]) => field.echo && Array.isArray(asked[field.echo])) ?? []
    const echo = field?.echo ?? of.echo
    const echoed = echo === undefined ? null : asked[echo]
    const ids: readonly unknown[] | null = Array.isArray(echoed) ? echoed : null
    if (ids && !name) return state === 'empty' ? [] : ids
    const count = ids && state !== 'empty' ? ids.length : countOf(size)
    return Array.from({ length: count }, (_, i) => inside(of, i, count, ids ? [name!, ids[i]] : undefined))
  }
  const map = ({ key, of, ...size }: NonNullable<Shape['map']>, at: At) => {
    const ids: readonly unknown[] | null = key.echo && asked[key.echo] !== undefined ? [asked[key.echo]].flat() : null
    const count = ids?.length ?? Math.max(size.usual, 1)
    const behind = { ...at, line: count }
    return Object.fromEntries(Array.from({ length: count }, (_, i) => {
      const here = { ...behind, index: at.index * 100 + i, place: (i + 0.5) / count }
      return [String(ids?.[i] ?? one(key, { ...here, path: `${at.path}/key${i}`, field: '' })), one(of, { ...here, path: `${at.path}/${i}` })]
    }))
  }
  const object = ({ seen, all }: NonNullable<Shape['fields']>, at: At) => Object.entries(all).reduce<Json>((done, [name, field]) => {
    const here = { ...at, path: `${at.path}/${name}`, field: name, around: `${at.around} ${at.field}` }
    if (field.seen < seen && (state === 'missing' || by(here, 'there') > field.seen / seen)) return done
    return { ...done, [name]: one(field, { ...here, start: at.start ?? momentIn(startIn(name, done)) }) }
  }, {})

  const one = (shape: Shape, at: At): unknown => {
    const { none = 0, seen, echo } = shape
    if (echo && ['string', 'number'].includes(typeof asked[echo])) return asked[echo]
    if (none && (none >= seen || state === 'missing' || by(at, 'none') < none / seen)) return null
    const ways: (() => unknown)[] = [
      ...(shape.fields ? [() => object(shape.fields!, at)] : []), ...(shape.map ? [() => map(shape.map!, at)] : []), ...(shape.list ? [() => list(shape.list!, at)] : []),
      ...(shape.dates ? [() => date(shape.dates!, at)] : []), ...(shape.words?.length ? [() => pick(shape.words!, by(at, 'word'))] : []),
      ...(shape.numeral ? [() => String(number(shape.numeral!, at))] : []), ...(shape.number ? [() => number(shape.number!, at)] : []), ...(shape.truth ? [() => by(at, 'truth') * (shape.truth!.yes + shape.truth!.no) < shape.truth!.yes] : []),
      ...(shape.texts ? [() => text(...pick(Object.entries(shape.texts!), chance(seed, at.field, at.index)), at)] : []),
    ]
    return ways.length ? pick(ways, ways.length > 1 ? by(at, 'way') : 0)() : null
  }
  return one(shape, { path: '', field: '', around: '', index: 0, place: 0.5, line: 1, start: null })
}

/** Pages look for things by these, so `who` an appointment is for stays as it is. */
const isKey = (field: string) => field === 'who' || isIdField(field)

/**
 * The same answer in another state. It works on any answer, also an example of the agent, because a page can need the very names that are in it.
 * With a shape only what is sometimes missing goes away, without one about a third of all that is no id and no date.
 */
export const vary = (answer: unknown, { input, seed, state }: Pick<Making, 'input' | 'seed' | 'state'>, shape: Shape | null): unknown => {
  const asked = new Set(Object.values(Object(input)).flat())
  const isAsked = (item: unknown) => asked.has(item) || Object.values(Object(item)).some((one) => asked.has(one))
  const again = (item: unknown, round: number): unknown => (round === 0 || !isObject(item) ? item
    : Object.fromEntries(Object.entries(item).map(([name, value]) => [name, name === 'id' || name === 'uid' ? (typeof value === 'number' ? value + round * 1000 : `${value}-${round}`) : value])))
  const isKept = (name: string, value: unknown, all: Shape['fields'], path: string) => {
    if (all) return !all.all[name] || all.all[name].seen >= all.seen
    return isKey(name) || isMomentField(name) || momentIn(value) !== null || typeof value === 'object' || chance(seed, path, name) > 1 / 3
  }
  const walk = (value: unknown, shape: Shape | undefined, field: string, path: string, isInList: boolean): unknown => {
    if (typeof value === 'string') {
      const isText = !isKey(field) && sortOfText(field, value) === 'words' && !isWord(field, value) && !shape?.words?.includes(value) && momentIn(value) === null && Number.isNaN(Number(value))
      return state === 'long' && isText ? lengthen(value) : value
    }
    if (Array.isArray(value)) {
      if (state === 'empty') return []
      const isFull = state !== 'many' || isInList || !value.length || value.length >= MANY || value.every(isAsked)
      const all = isFull ? value : Array.from({ length: MANY }, (_, i) => again(value[i % value.length], Math.floor(i / value.length)))
      const sorts = shape?.list?.by ?? {}
      return all.map((item, i) => walk(item, sorts[sortOfItem(item) ?? ''] ?? shape?.list?.of ?? undefined, field, `${path}/${i}`, true))
    }
    if (!isObject(value)) return value
    const kept = Object.entries(value).filter(([name, one]) => state !== 'missing' || (!path && !shape) || isKept(name, one, shape?.fields, path))
    const next = Object.fromEntries(kept.map(([name, one]) => [name, walk(one, shape?.fields?.all[name] ?? shape?.map?.of, name, `${path}/${name}`, isInList)]))
    const lists = Object.values(next).filter(Array.isArray)
    return lists.length === 1 ? Object.fromEntries(Object.entries(next).map(([name, one]) => [name, TOTAL.test(name) && typeof one === 'number' ? lists[0].length : one])) : next
  }
  return walk(answer, shape ?? undefined, '', '', false)
}
