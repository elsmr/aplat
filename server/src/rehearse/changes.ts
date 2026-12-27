import type { KnownAction } from '../things/kinds.ts'

type Json = Readonly<Record<string, any>>
type Shows = NonNullable<KnownAction['shows']>

const inEach = (answer: unknown, change: (one: Json) => Json) => (Array.isArray(answer) ? answer.map((one) => change(Object(one))) : answer)
const areaOf = (name: unknown) => String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_')

/** What these services of Home Assistant leave behind. Of all others, like a scene or a script, nobody but the home knows it. */
const ON_OFF = ['light', 'switch', 'fan', 'input_boolean', 'humidifier', 'siren', 'automation']
const AFTER: Readonly<Record<string, { domains: readonly string[], becomes: (now: Json, data: Json) => { state?: string, attributes?: Json } }>> = {
  turn_on: { domains: ON_OFF, becomes: (_, { brightness_pct: percent, brightness = typeof percent === 'number' ? Math.round(percent * 2.55) : undefined }) => ({ state: 'on', ...(brightness !== undefined && { attributes: { brightness } }) }) },
  turn_off: { domains: [...ON_OFF, 'media_player', 'climate'], becomes: () => ({ state: 'off' }) },
  toggle: { domains: ON_OFF, becomes: ({ state }) => ({ state: state === 'on' ? 'off' : 'on' }) },
  lock: { domains: ['lock'], becomes: () => ({ state: 'locked' }) },
  unlock: { domains: ['lock'], becomes: () => ({ state: 'unlocked' }) },
  open_cover: { domains: ['cover'], becomes: () => ({ state: 'open', attributes: { current_position: 100 } }) },
  close_cover: { domains: ['cover'], becomes: () => ({ state: 'closed', attributes: { current_position: 0 } }) },
  set_cover_position: { domains: ['cover'], becomes: (_, { position }) => ({ state: position > 0 ? 'open' : 'closed', attributes: { current_position: position } }) },
  media_play: { domains: ['media_player'], becomes: () => ({ state: 'playing' }) },
  media_pause: { domains: ['media_player'], becomes: () => ({ state: 'paused' }) },
  media_play_pause: { domains: ['media_player'], becomes: ({ state }) => ({ state: state === 'playing' ? 'paused' : 'playing' }) },
  volume_set: { domains: ['media_player'], becomes: (_, { volume_level }) => ({ attributes: { volume_level } }) },
  set_temperature: { domains: ['climate'], becomes: (_, { temperature }) => (temperature === undefined ? {} : { attributes: { temperature } }) },
  set_hvac_mode: { domains: ['climate'], becomes: (_, { hvac_mode }) => ({ state: String(hvac_mode) }) },
  set_value: { domains: ['input_number', 'number', 'input_text', 'text'], becomes: (_, { value }) => ({ state: String(value) }) },
  select_option: { domains: ['input_select', 'select'], becomes: (_, { option }) => ({ state: String(option) }) },
}

/** The input of `call_service` in the answers of `states`, and of `ask_service` for a list. */
export const afterService: Shows = (input, { action, input: asked, answer }) => {
  const { domain, service, target, data } = Object(input) as Json
  const what = { ...Object(data), ...Object(target) } as Json
  const ids = [what.entity_id ?? []].flat()
  const areas = [what.area_id ?? []].flat()
  if (action === 'states') {
    const after = Object.hasOwn(AFTER, service) ? AFTER[service] : null
    return inEach(answer, (one) => {
      const own = String(one.entity_id).split('.')[0]
      const isMeant = ids.includes(one.entity_id) || ids.includes('all') || (one.area && areas.includes(areaOf(one.area)))
      if (!after?.domains.includes(own) || !isMeant || ![own, 'homeassistant'].includes(domain)) return one
      const { state = one.state, attributes } = after.becomes(one, what)
      return { ...one, state, attributes: { ...one.attributes, ...attributes }, ...(state !== one.state && { last_changed: new Date().toISOString() }) }
    })
  }
  if (domain !== 'todo' || action !== 'ask_service' || Object(asked).service !== 'get_items') return answer
  return Object.fromEntries(Object.entries(Object(answer)).map(([id, list]) => {
    const items: readonly Json[] = Object(list).items ?? []
    const isIt = ({ uid, summary }: Json) => [what.item].flat().some((one) => one === uid || one === summary)
    const after = !ids.includes(id) ? items
      : service === 'add_item' ? [...items, { uid: `pretended-${what.item}`, summary: what.item, status: 'needs_action' }]
        : service === 'remove_item' ? items.filter((one) => !isIt(one))
          : service === 'update_item' ? items.map((one) => (isIt(one) ? { ...one, ...(what.status && { status: what.status }), ...(what.rename && { summary: what.rename }) } : one)) : items
    return [id, { ...Object(list), items: after }]
  }))
}

export const afterTick: Shows = (input, { action, answer }) => {
  const { id, done } = Object(input)
  return action === 'list_groceries' ? inEach(answer, (one) => (one.id === id ? { ...one, isDone: done } : one)) : answer
}
/** What is on the list already gets more, as Norish does it. */
export const afterAdding: Shows = (input, { action, answer }) => {
  const { name, amount = null, unit = null } = Object(input)
  if (action !== 'list_groceries' || !Array.isArray(answer)) return answer
  const isSame = (one: Json) => !one.isDone && String(one.name).toLowerCase() === String(name).trim().toLowerCase() && (one.unit ?? null) === unit
  if (answer.some(isSame)) return inEach(answer, (one) => (isSame(one) ? { ...one, amount: one.amount === null && amount === null ? null : (one.amount ?? 0) + (amount ?? 0) } : one))
  return [...answer, { id: `pretended-${name}`, name, unit, amount, isDone: false, storeId: null, sortOrder: answer.length }]
}
