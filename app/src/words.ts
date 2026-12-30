import type { Connection, Dashboard, Need, Offer, Origin, Screen, Uses, Version } from '../../server/src/api.ts'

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
export const builtAt = (version: string) => version.match(/\d{4}-\d\d-\d\d \d\d:\d\d$/)?.[0] ?? ''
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

/** The screens that still have an older version of it: what an agent makes only comes there when someone says so. */
export const behindOn = (screens: readonly Screen[], dashboard: string) => screens.filter((screen) => screen.dashboard === dashboard && screen.olderVersion !== null)

/** Who began a dashboard that comes with Aplat, or brought one of others, as the server writes it. */
const [APLAT, OTHERS] = ['Aplat', 'Someone else']
/** One change of a dashboard, with the version that came of it. */
export type Change = { version: string, said: string, at: string, by: string | null }
const saidOf = ({ asked, text, by }: Version, isFirst: boolean) =>
  (isFirst && (by === APLAT || by === OTHERS) ? 'As it was installed' : by === OTHERS ? 'Another version' : asked ?? (text.startsWith('Changed') ? 'Changed by hand' : text.startsWith('Back') ? 'Back to an older version' : text.startsWith('Put') ? 'Put back' : 'Saved'))
/** What is left of a dashboard at the moment that it was deleted. */
const isNothing = ({ asked, text }: Version) => asked === null && text.startsWith('Deleted ')
/** The newest first. An agent saves often for one wish, and those are one change. */
export const changesOf = (versions: readonly Version[]): Change[] => versions.filter((one) => !isNothing(one)).toReversed().reduce<Change[]>((all, one, i) => {
  const [last, said] = [all[0], saidOf(one, i === 0)]
  const next = { version: one.version, said, at: one.at, by: one.by === APLAT || one.by === OTHERS ? null : one.by }
  return last && one.asked !== null && last.said === said && last.by === next.by ? [next, ...all.slice(1)] : [next, ...all]
}, [])

/** What a page takes from apps. It is whole without those in `optional`. */
export type Takes = { uses: Uses, optional: readonly string[] }
const notThere = (ids: readonly string[], connections: readonly Pick<Connection, 'id'>[]) => ids.filter((id) => !connections.some((one) => one.id === id))
/** The ids of apps that it cannot do without and that are not connected. */
export const missingIn = ({ uses, optional }: Takes, connections: readonly Pick<Connection, 'id'>[]) => notThere(Object.keys(uses).filter((id) => !optional.includes(id)), connections)

/** As people say it: "github.com/ada/walls, folder kitchen, as it was at 1a2b3c4". */
export const placeOf = ({ address, folder, commit, version }: Origin) => ({ name: address.replace(/^https:\/\//, '').replace(/\.git$/, ''), rest: `${folder && `, folder ${folder}`}, ${version ?? `as it was at ${commit.slice(0, 7)}`}` })

const NOTHING = 'nothing'
const keyOf = ({ from, id }: Pick<Offer, 'from' | 'id'>) => `${from} ${id}`
const nameOfNeed = ({ name, ask }: Pick<Need, 'name' | 'ask'>) => ask ?? name.replace(/[.-]/g, ' ').replace(/^./, (first) => first.toUpperCase())
/** Whoever chooses a scene knows that it is there to start. */
const RIGHTS: Record<string, string | null> = { switch: 'switch it', dim: 'dim it', start: null, tick: 'tick things off', recipe: 'show recipes' }
/** What a person may choose for each need, when the home has something that fits, and for those that it cannot do without also when it has not. What is chosen stays in it, also while its app is offline. */
export const choosableIn = (needs: readonly Need[], offers: Readonly<Record<string, readonly Offer[]>>) => needs.filter(({ many }) => !many).flatMap((need) => {
  const all = offers[need.name] ?? []
  const those = need.now && !all.some((one) => keyOf(one) === keyOf(need.now!)) ? [need.now, ...all] : all
  const does = need.can.map((right) => (right in RIGHTS ? RIGHTS[right] : right)).filter((one) => one !== null)
  return those.length || !need.optional ? [{
    name: need.name, label: nameOfNeed(need), value: need.now ? keyOf(need.now) : NOTHING, may: does.length ? `It may ${listOf(does)}` : null,
    options: [{ value: NOTHING, label: those.length ? (need.optional ? 'Nothing' : 'Choose') : 'Nothing fits yet' }, ...those.map((one) => ({ value: keyOf(one), label: one.label }))],
  }] : []
})
/** What the server is asked for each of them that is another one now. */
export const changedIn = (rows: ReturnType<typeof choosableIn>, values: Readonly<Record<string, string>>) => rows.filter(({ name, value }) => values[name] && values[name] !== value).map(({ name }) => {
  const [from, ...id] = values[name].split(' ')
  return values[name] === NOTHING ? { name, offer: null } : { name, offer: { from, thing: id.join(' ') } }
})

/** The app of the catalog that a connection is of. A second one of the same has a number or a name behind it. */
export const appOf = <A extends { id: string, connect: string }>({ id, kind }: Pick<Connection, 'id' | 'kind'>, catalog: readonly A[]): A | undefined =>
  catalog.find((one) => one.id === id) ?? catalog.find(({ connect }) => connect === kind && !['mcp', 'api', 'sign-in'].includes(connect)) ?? catalog.find((one) => one.id === id.replace(/-\d+$/, ''))
/** Where it is, without what only a program needs. */
/** "supervisor" is the name of the Home Assistant that Aplat runs in, only for its apps. */
export const hostOf = (address: unknown) => {
  const host = typeof address === 'string' && URL.canParse(address) ? new URL(address).host : null
  return host === 'supervisor' ? 'This Home Assistant' : host
}
/** What is wrong with it, in words. Null when nothing is. */
export const stateOfConnection = ({ state, awaySince, problem }: Pick<Connection, 'state' | 'awaySince' | 'problem'>) =>
  ({ works: null, unused: null, starting: null, away: [`Offline${awaySince ? ` since ${when(awaySince)}` : ''}`, problem?.replace(/^.* is offline(: |\.)/, '').replace(/\.$/, '')].filter(Boolean).join(': '), 'signed-out': problem?.replace(/\.$/, '') ?? 'Its sign-in is over' })[state]

/** Someone pastes an address where they could also search. */
export const isAddress = (text: string) => /^(https?:\/\/\S+|localhost(:\d+)?(\/\S*)?|[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?)$/i.test(text.trim())
/** At home most things have no certificate, elsewhere all have one. */
export const withStart = (text: string) => {
  const address = text.trim()
  if (/^https?:\/\//i.test(address)) return address
  return `${/^(localhost|[\w-]+\.local|\d+\.\d+\.\d+\.\d+)([:/]|$)|:\d+/i.test(address) ? 'http' : 'https'}://${address}`
}

/** Who made it, in one or two words for a tag. */
export const makerOf = ({ madeBy, author, from }: Pick<Dashboard, 'madeBy' | 'author' | 'from'>) => ({
  aplat: 'Built in', you: 'Made by you', others: author ?? from?.address.match(/^https:\/\/[^/]+\/([^/]+)/)?.[1] ?? 'Installed',
})[madeBy]
export const onScreens = (count: number) => (count ? `On ${count} ${count === 1 ? 'screen' : 'screens'}` : 'Not on a screen')

const ISSUES = 'https://github.com/elsmr/aplat/issues/new'
/** GitHub answered to 6500 letters and not to 7000, tried on 29 December 2026, also for who has to sign in first. */
const LONGEST = 6000
/** The address of a new issue at GitHub with all of it filled in, by the ids in `.github/ISSUE_TEMPLATE/problem.yml`. Of the log only the newest lines that fit. */
export const issueFor = ({ what, about, log }: { what: string, about: string, log: string | null }): { address: string, isWhole: boolean } => {
  const addressWith = (lines: readonly string[]) => `${ISSUES}?${new URLSearchParams({ template: 'problem.yml', title: what.slice(0, 80), what, report: about, ...(lines.length && { log: lines.join('\n') }) })}`
  const lines = log ? log.split('\n') : []
  const from = lines.findIndex((_, i) => addressWith(lines.slice(i)).length <= LONGEST)
  return { address: addressWith(from < 0 ? [] : lines.slice(from)), isWhole: from === 0 || !lines.length }
}
