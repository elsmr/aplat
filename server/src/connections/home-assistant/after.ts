import type { KnownAction } from '../../things/connection.ts'

type Json = Readonly<Record<string, unknown>>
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
  set_cover_position: { domains: ['cover'], becomes: (_, { position }) => ({ state: Number(position) > 0 ? 'open' : 'closed', attributes: { current_position: position } }) },
  media_play: { domains: ['media_player'], becomes: () => ({ state: 'playing' }) },
  media_pause: { domains: ['media_player'], becomes: () => ({ state: 'paused' }) },
  media_play_pause: { domains: ['media_player'], becomes: ({ state }) => ({ state: state === 'playing' ? 'paused' : 'playing' }) },
  volume_set: { domains: ['media_player'], becomes: (_, { volume_level }) => ({ attributes: { volume_level } }) },
  set_temperature: { domains: ['climate'], becomes: (_, { temperature }) => (temperature === undefined ? {} : { attributes: { temperature } }) },
  set_hvac_mode: { domains: ['climate'], becomes: (_, { hvac_mode }) => ({ state: String(hvac_mode) }) },
  set_preset_mode: { domains: ['climate', 'fan'], becomes: (_, { preset_mode }) => ({ attributes: { preset_mode } }) },
  set_percentage: { domains: ['fan'], becomes: (_, { percentage }) => ({ state: Number(percentage) > 0 ? 'on' : 'off', attributes: { percentage } }) },
  set_value: { domains: ['input_number', 'number', 'input_text', 'text'], becomes: (_, { value }) => ({ state: String(value) }) },
  select_option: { domains: ['input_select', 'select'], becomes: (_, { option }) => ({ state: String(option) }) },
}

/** The input of `call_service` in the answers of `states`, and of `ask_service` for a list. */
export const afterService: Shows = (input, { action, input: asked, answer }) => {
  const { domain, service, target, data }: { domain: string, service: string, target?: unknown, data?: unknown } = Object(input)
  const what = { ...Object(data), ...Object(target) } as Json
  const ids = [what.entity_id ?? []].flat() as unknown[]
  const areas = [what.area_id ?? []].flat() as unknown[]
  if (action === 'states') {
    const after = Object.hasOwn(AFTER, service) ? AFTER[service] : null
    return inEach(answer, (one) => {
      const own = String(one.entity_id).split('.')[0]
      const isMeant = ids.includes(one.entity_id) || ids.includes('all') || (one.area && areas.includes(areaOf(one.area)))
      if (!after?.domains.includes(own) || !isMeant || ![own, 'homeassistant'].includes(domain)) return one
      const { state = one.state, attributes } = after.becomes(one, what)
      return { ...one, state, attributes: { ...Object(one.attributes), ...attributes }, ...(state !== one.state && { last_changed: new Date().toISOString() }) }
    })
  }
  if (domain !== 'todo' || action !== 'ask_service' || Object(asked).service !== 'get_items') return answer
  return Object.fromEntries(Object.entries(Object(answer)).map(([id, list]) => {
    const items: readonly Json[] = Object(list).items ?? []
    const isIt = ({ uid, summary }: Json) => [what.item].flat().some((one) => one === uid || one === summary)
    const after = !ids.includes(id) ? items
      : service === 'add_item' ? [...items, { uid: `pretended-${what.item}`, summary: what.item, status: 'needs_action' }]
        : service === 'remove_item' ? items.filter((one) => !isIt(one))
          : service === 'update_item' ? items.map((one) => (isIt(one) ? { ...one, ...(what.status ? { status: what.status } : {}), ...(what.rename ? { summary: what.rename } : {}) } : one)) : items
    return [id, { ...Object(list), items: after }]
  }))
}
