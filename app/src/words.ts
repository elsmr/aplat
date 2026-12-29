import type { Connection, Dashboard, Example, Found, Job, Need, Offer, Origin, Screen, Uses, Version } from '../../server/src/api.ts'

export type * from '../../server/src/api.ts'

const list = new Intl.ListFormat('en-GB')
export const listOf = (words: readonly string[]) => list.format(words)

const DAY = 24 * 3_600_000
/** "11:26" today, then "Yesterday", the day of the week, and the date. */
export const when = (at: string | number, now = new Date()) => {
  const then = new Date(at)
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(then).setHours(0, 0, 0, 0)) / DAY)
  if (days <= 0) return then.toLocaleTimeString('en-GB', { timeStyle: 'short' })
  if (days === 1) return 'Yesterday'
  return then.toLocaleDateString('en-GB', days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' })
}

const LOW = 20
export const batteryOf = ({ battery }: Pick<Screen, 'battery'>) => {
  if (!battery || battery.power === 'none') return null
  const share = battery.percent === null ? [] : [`${battery.percent}%`]
  const words = { charging: [...share, 'charging'], full: ['Full'], usb: [...share, 'on the cable'], battery: [...share, battery.percent !== null && battery.percent < LOW ? 'charge it soon' : 'not charging'] }[battery.power]
  return words.join(', ').replace(/^./, (first) => first.toUpperCase())
}

/** The build time stands at the end of a version, and the screen refuses what is not newer. */
const builtAt = (version: string) => version.match(/\d{4}-\d\d-\d\d \d\d:\d\d$/)?.[0] ?? ''
/** The day that it was built, like "26 December", which says more than a commit. */
export const versionOf = (version: string) => (builtAt(version) ? new Date(builtAt(version).replace(' ', 'T')).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(builtAt(version).startsWith(String(new Date().getFullYear())) ? {} : { year: 'numeric' }) }) : version)
export const canUpdate = ({ firmware, isOnline, panel, update }: Screen, newest: string | null) =>
  Boolean(newest && firmware && isOnline && panel.isLive && builtAt(newest) > builtAt(firmware) && (!update || ['failed', 'done'].includes(update.step)))
export const updateOf = ({ update }: Pick<Screen, 'update'>) => (update ? {
  sending: `Getting the new version, ${update.percent}%. It goes on working meanwhile.`, starting: 'Starting the new version', trial: 'The new version runs. In a minute it is sure that it works.',
  done: 'The new version works', failed: `The new version did not work: ${update.problem} The old one runs again.`,
}[update.step] : null)

/** Whether it was ever seen since the server started. A new one waits for that. */
export const isWaiting = ({ isOnline, lastSeen }: Pick<Screen, 'isOnline' | 'lastSeen'>) => !isOnline && !lastSeen
export const awayOf = (screen: Pick<Screen, 'isOnline' | 'lastSeen'>, now?: Date) =>
  (screen.isOnline ? null : screen.lastSeen ? `Offline since ${when(screen.lastSeen, now)}` : 'Not connected yet')
/** One that never came is only new. */
export const isWrong = ({ isOnline, lastSeen, troubles }: Pick<Screen, 'isOnline' | 'lastSeen' | 'troubles'>) => (!isOnline && lastSeen !== null) || Object.keys(troubles).length > 0
export const showsOf = (screen: Screen, dashboards: readonly Pick<Dashboard, 'id' | 'name'>[]) =>
  (screen.dashboard ? `${dashboards.find(({ id }) => id === screen.dashboard)?.name ?? screen.dashboard}${screen.dashboards.length > 1 ? ` and ${screen.dashboards.length - 1} more` : ''}` : screen.hasUrl ? 'Shows a page of your own' : 'Nothing on it yet')

/** The names of the screens that show this version now. `newest` is the newest there is. */
export const shownOn = (screens: readonly Screen[], dashboard: string, version: string | null, newest: string | null) =>
  screens.filter((screen) => screen.dashboard === dashboard && (screen.olderVersion ?? newest) === version).map(({ name }) => name)

/** What someone asked for, and the version that came of it, or the one before while nothing came yet. `version` is null when there is none at all. */
export type Turn = { id: string, version: string | null, said: string, at: string | number | null, by: string | null, reply: string | null, job: Job | null }
const saidOf = ({ asked, text }: Version) => asked ?? (text.startsWith('Changed') ? 'Changed by hand' : text.startsWith('Back') ? 'Back to an older version' : text.startsWith('Put') ? 'Put back' : 'Saved')
/** What is left of a dashboard at the moment that it was deleted. */
const isNothing = ({ asked, text }: Version) => asked === null && text.startsWith('Deleted ')
/** The oldest first. An agent saves often for one wish, and those are one turn. A `job` that is not over is the last one, with what it saved. */
export const turnsOf = (all: readonly Version[], job: Job | null): Turn[] => {
  const versions = all.filter((one) => !isNothing(one))
  const isOfJob = ({ at, by }: Version) => job !== null && !job.isOver && by === job.by && new Date(at).getTime() >= job.startedAt - 1000
  const [mine, before] = [versions.filter(isOfJob), versions.filter((one) => !isOfJob(one)).toReversed()]
  const turns = before.reduce<Turn[]>((all, one) => {
    const last = all.at(-1)
    const isSame = last && one.asked !== null && last.said === one.asked && last.by === one.by
    const turn = { id: isSame ? last.id : one.version, version: one.version, said: saidOf(one), at: one.at, by: one.by, reply: one.reply ?? (isSame ? last.reply : null), job: null }
    return isSame ? [...all.slice(0, -1), turn] : [...all, turn]
  }, [])
  if (!job || job.isOver) return turns
  return [...turns, { id: job.id, version: mine[0]?.version ?? turns.at(-1)?.version ?? null, said: job.said ?? 'Your agent makes something', at: job.startedAt, by: job.by, reply: mine[0]?.reply ?? null, job }]
}

/** What a page takes from apps. It is whole without those in `optional`. */
export type Takes = { uses: Uses, optional: readonly string[] }
const notThere = (ids: readonly string[], connections: readonly Pick<Connection, 'id'>[]) => ids.filter((id) => !connections.some((one) => one.id === id))
/** The ids of apps that it cannot do without and that are not connected. */
export const missingIn = ({ uses, optional }: Takes, connections: readonly Pick<Connection, 'id'>[]) => notThere(Object.keys(uses).filter((id) => !optional.includes(id)), connections)
/** Those that it can do without, but could do more with. */
export const extraIn = ({ optional }: Takes, connections: readonly Pick<Connection, 'id'>[]) => notThere(optional, connections)

/** As people say it: "github.com/ada/walls, folder kitchen, as it was at 1a2b3c4". */
export const placeOf = ({ address, folder, commit }: Origin) => ({ name: address.replace(/^https:\/\//, '').replace(/\.git$/, ''), rest: `${folder && `, folder ${folder}`}, as it was at ${commit.slice(0, 7)}` })

/** Each text once, with all places where it stands. */
export const foundOnce = (all: readonly Found[]) => [...new Set(all.map(({ text }) => text))].map((text) => {
  const some = all.filter((one) => one.text === text)
  return { text, why: some[0].why, canStay: some.every(({ canStay }) => canStay), where: some.map(({ path, line }) => `${path}${line ? `, line ${line}` : ''}`) }
})

const NOTHING = 'nothing'
const keyOf = ({ from, id }: Pick<Offer, 'from' | 'id'>) => `${from} ${id}`
const nameOfNeed = ({ name, ask }: Pick<Need, 'name' | 'ask'>) => ask ?? name.replace(/[.-]/g, ' ').replace(/^./, (first) => first.toUpperCase())
/** What a person may choose for each need that a page can do without, when the home has something that fits. What is chosen stays in it, also while its app is away. */
export const choosableIn = (needs: readonly Need[], offers: Readonly<Record<string, readonly Offer[]>>) => needs.filter(({ optional, many }) => optional && !many).flatMap((need) => {
  const all = offers[need.name] ?? []
  const those = need.now && !all.some((one) => keyOf(one) === keyOf(need.now!)) ? [need.now, ...all] : all
  return those.length ? [{ name: need.name, label: nameOfNeed(need), value: need.now ? keyOf(need.now) : NOTHING, options: [{ value: NOTHING, label: 'Nothing' }, ...those.map((one) => ({ value: keyOf(one), label: one.label }))] }] : []
})
/** What the server is asked for each of them that is another one now. */
export const changedIn = (rows: ReturnType<typeof choosableIn>, values: Readonly<Record<string, string>>) => rows.filter(({ name, value }) => values[name] && values[name] !== value).map(({ name }) => {
  const [from, ...id] = values[name].split(' ')
  return values[name] === NOTHING ? { name, offer: null } : { name, offer: { from, thing: id.join(' ') } }
})

/** Someone pastes an address where they could also search. */
export const isAddress = (text: string) => /^(https?:\/\/\S+|localhost(:\d+)?(\/\S*)?|[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?)$/i.test(text.trim())
/** At home most things have no certificate, elsewhere all have one. */
export const withStart = (text: string) => {
  const address = text.trim()
  if (/^https?:\/\//i.test(address)) return address
  return `${/^(localhost|[\w-]+\.local|\d+\.\d+\.\d+\.\d+)([:/]|$)|:\d+/i.test(address) ? 'http' : 'https'}://${address}`
}

const WAYS: Record<Turn['id'], string> = { states: 'read', call_service: 'switch something' }
/** What was only pretended, like "ha call_service", in words. */
export const pretendedOf = (all: readonly string[], nameOf: (app: string) => string) => {
  const last = all.at(-1)
  if (!last) return null
  const [app, action] = last.split(' ')
  return `Only pretended: ${nameOf(app)} would ${WAYS[action] ?? action.replaceAll('_', ' ')}`
}

/** Whether what a preview shows is real, for the apps whose data on it is made up. */
export const dataOf = (madeUp: readonly string[], isAll: boolean) =>
  (madeUp.length ? `The data of ${listOf(madeUp)} is made up${isAll ? '' : ', the rest is real'}.` : 'Real data.')

/** Who made it: Aplat, somebody else, or the people of this home. One that starts from a built-in one is called like that, with a number when there are more. */
export const madeBy = ({ id, from }: Pick<Dashboard, 'id' | 'from'>, examples: readonly Pick<Example, 'id'>[]): { who: 'aplat' | 'you' | 'others', name: string } => {
  if (from) return { who: 'others', name: from.address.match(/^https:\/\/[^/]+\/([^/]+)/)?.[1] ?? placeOf(from).name }
  return examples.some((one) => id.replace(/-\d+$/, '') === one.id) ? { who: 'aplat', name: 'Built in' } : { who: 'you', name: 'Made by you' }
}
export const onScreens = (count: number) => (count ? `On ${count} ${count === 1 ? 'screen' : 'screens'}` : 'Not on a screen')
