import type { Asking } from '../actions/actions.ts'
import type { Uses } from '../actions/visit.ts'
import { choicesFitting } from '../dashboards/dashboard.ts'
import type { Dashboard, Picked } from '../dashboards/dashboard.ts'

/**
 * What a page with something from others in it can do in Home Assistant. A list of what may, because too much else can open a
 * lock: `conversation.process`, `mqtt.publish`, `scene.apply`, a shell command. A service of these reaches only things of its own kind.
 */
const HARMLESS = ['calendar', 'climate', 'counter', 'cover', 'date', 'datetime', 'fan', 'humidifier', 'input_boolean', 'input_datetime', 'input_number', 'input_select', 'input_text', 'light', 'media_player', 'notify', 'number',
  'persistent_notification', 'remote', 'select', 'shopping_list', 'switch', 'text', 'time', 'timer', 'todo', 'tts', 'vacuum', 'water_heater', 'weather']
export const NEVER = ['lock', 'alarm_control_panel']
/** These do whatever the home put in them, so only the very one that the person chose. */
const STARTS: Readonly<Record<string, readonly string[]>> = {
  scene: ['turn_on'], script: ['turn_on', 'turn_off', 'toggle'], automation: ['turn_on', 'turn_off', 'toggle', 'trigger'], button: ['press'], input_button: ['press'],
}
/** Each does the same for any kind of thing. */
const FOR_ALL = ['turn_on', 'turn_off', 'toggle']

type Json = Readonly<Record<string, unknown>>
export const kindOf = (id: string) => id.split('.')[0]
/** Home Assistant also takes ids in one text, with commas. */
export const idsIn = (value: unknown) => (value === undefined ? [] : [value].flat().flatMap((one) => String(one).split(',')).map((one) => one.trim().toLowerCase()))

const FROM_OTHERS = 'A page with something from others in it'
/** Why a service is refused, null when it is not. `chosen` are the ids that the person said yes to. */
export const refusalOf = (input: unknown, chosen: readonly string[], who = FROM_OTHERS): string | null => {
  const { domain, service, target, data } = Object(input) as Json
  const [goal, more] = [Object(target), Object(data)] as Json[]
  const ids = [...idsIn(goal.entity_id), ...idsIn(more.entity_id)]
  const name = `${domain}.${service}`
  if (NEVER.includes(String(domain)) || ids.some((id) => NEVER.includes(kindOf(id)))) return `${who} never gets locks or alarms, so not "${name}".`
  if (HARMLESS.includes(String(domain))) return null
  /** Nothing but ids: a room can have a script in it, and what goes along could name a lock. */
  const isOnlyIds = [goal, more].every((one) => Object.keys(one).every((field) => field === 'entity_id'))
  const isScript = domain === 'script' && !STARTS.script.includes(String(service))
  const wanted = isScript ? [`script.${service}`, ...ids] : ids
  const isKnown = isScript || (typeof domain === 'string' && Object.hasOwn(STARTS, domain) && STARTS[domain].includes(String(service))) || (domain === 'homeassistant' && FOR_ALL.includes(String(service)))
  const mayBe = (id: string) => {
    const [kind, isStart] = [kindOf(id), Object.hasOwn(STARTS, kindOf(id))]
    const fits = domain === 'homeassistant' ? isStart || HARMLESS.includes(kind) : kind === domain
    return fits && (!isStart || chosen.includes(id))
  }
  if (isKnown && isOnlyIds && wanted.length && wanted.every(mayBe)) return null
  return `${who} may start only the scenes, scripts, automations and buttons that you chose for it, and "${name}" is not one.`
}

/** The same actions, without what such a page may not do. Whatever stands behind them never hears of it. `who` is for the reason. */
export const guarded = <T extends Asking>(actions: T, starts: Uses, who?: string): T => {
  const refusal = (connection: string, action: string, input: unknown) => {
    if (action === 'call_service') return refusalOf(input, starts[connection] ?? [], who)
    return action === 'ask_service' && NEVER.includes(String(Object(input).domain)) ? refusalOf(input, [], who) : null
  }
  return {
    ...actions,
    call: async (connection, action, input) => {
      const why = refusal(connection, action, input)
      if (why) throw new Error(why)
      return actions.call(connection, action, input)
    },
    follow: (connection, action, input, how, hear) => {
      const problem = refusal(connection, action, input)
      if (!problem) return actions.follow(connection, action, input, how, hear)
      queueMicrotask(() => hear({ answer: null, problem, at: null, isSample: false, isAsked: false }))
      return () => {}
    },
  }
}

/** What someone chose to be started, by connection. An example in the file is not a choice. */
export const startsIn = ({ choices, uses }: Pick<Dashboard, 'choices' | 'uses'>, text: string | null): Readonly<Record<string, readonly Picked[]>> => {
  const chosen = (() => {
    try {
      return choicesFitting(choices, JSON.parse(text ?? '{}'))
    } catch {
      return {}
    }
  })()
  const all = Object.entries(chosen).flatMap(([name, value]) => {
    const choice = choices[name]
    if (!('from' in choice) || !uses[choice.from[0]]?.includes('call_service')) return []
    return ([value].flat() as Picked[]).filter(({ id }) => /^[a-z_]+\.[a-z0-9_]+$/.test(id) && Object.hasOwn(STARTS, kindOf(id))).map((one) => ({ app: choice.from[0], one }))
  })
  return Object.fromEntries(Object.entries(Object.groupBy(all, ({ app }) => app)).map(([app, some = []]) => [app, some.map(({ one }) => one)]))
}
export const idsOf = (starts: ReturnType<typeof startsIn>): Uses => Object.fromEntries(Object.entries(starts).map(([app, some]) => [app, some.map(({ id }) => id)]))
