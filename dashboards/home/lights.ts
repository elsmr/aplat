/** The lamps: Controls, the rooms, one room, group or lamp at a time, and the scenes. */
import { levelOfAll, levelsFor } from './things.ts'
import { airSteps } from './climate.ts'
import { holds, html, icon, old, on, opens, percent, pill, pillar, plural, pressed, round, toggle } from './parts.ts'
import type { Html } from './parts.ts'
import type { Home, Light } from './things.ts'
import type { App, View } from './views.ts'

/** The ground floor counts as one large room. */
export const GROUND = '@ground'
/** In letters. A longer one takes two smaller lines. */
const LONG_NAME = 12
/** A lamp that cannot be dimmed has only these two. */
const LEVELS: readonly (readonly [text: string, level: number])[] = [['Off', 0], ['Soft', 30], ['Normal', 60], ['Full', 100]]
const SIGNS: readonly (readonly [words: RegExp, sign: string])[] = [[/living|sofa/, 'sofa'], [/kitchen/, 'cooking-pot'], [/dining/, 'utensils'], [/hall|entrance|stairs/, 'door-open'], [/bed|guest|kid/, 'bed'], [/bath|shower/, 'bath'], [/office|study|desk/, 'briefcase']]
const signOf = (room: string) => SIGNS.find(([words]) => words.test(room.toLowerCase()))?.[1] ?? null

/** What a `target` is: a room, the ground floor, a group or one lamp, each by its name. Pure. */
export const lightsOf = (home: Home) => {
  const roomNamed = (target: string) => home.rooms.find(({ id }) => id === target)
  /** What gets one order: the lamp or group with that name, or the group that is a whole room. Null for a room or floor with several. */
  const oneFor = (target: string) => (home.lightNamed(target) ? target : roomNamed(target)?.group ?? null)
  /** Every single lamp once. */
  const lampsOf = (target: string) => {
    const one = oneFor(target)
    const names = one && home.groups.lampsIn(one)
    return target === GROUND ? home.ground : home.lamps.filter(({ name, room }) => (names ? names.includes(name) : room === target))
  }
  const levelOf = (target: string) => { const one = oneFor(target); return one ? home.lightNamed(one).level : levelOfAll(lampsOf(target)) }
  const nameOf = (target: string) => (target === GROUND ? home.ground[0]?.floor?.name ?? 'All lamps' : roomNamed(target)?.name ?? home.lightNamed(target)?.label ?? null)
  const canDim = (target: string) => lampsOf(target).some(({ isDimmable }) => isDimmable)
  const rowsOf = (target: string) => {
    const names = target === GROUND ? home.groups.among(home.ground.map(({ name }) => name)) : home.groups.isGroup(target) ? home.groups.inGroup(target) : null
    return names ? names.map(home.lightNamed) : roomNamed(target)?.rows ?? []
  }
  return {
    lampsOf, levelOf, nameOf, rowsOf, roomNamed,
    isThere: (target: string) => (target === GROUND ? home.ground.length > 0 : Boolean(roomNamed(target) ?? home.lightNamed(target))),
    /** Dimming lights no lamp that is off, unless all are. One order for a group would, so then each lamp gets its own. */
    levelsAt: (target: string, level: number) => {
      const [one, lamps] = [oneFor(target), lampsOf(target)]
      const lit = lamps.filter((lamp) => lamp.level > 0)
      if (level > 0 && canDim(target) && lit.length > 0 && lit.length < lamps.length) return levelsFor(lit, level)
      return one ? { [one]: level } : levelsFor(lamps, level)
    },
    devicesOf: (target: string) => roomNamed(target)?.devices ?? [],
    canDim,
  }
}

const stateOf = ({ isThere, level, isDimmable }: Light) => (!isThere ? 'Does not answer' : !level ? 'Off' : isDimmable ? percent(level) : 'On')
const DEVICE_PAGES: Readonly<Record<string, string>> = { climate: 'Heat', media: 'Music' }

type Room = Home['rooms'][number]
/** A room, or something else with lamps that stands in its place. */
type Place = { id: string, name: string, lamps: readonly Light[], status: string, sign?: string }
type Row = { target: string, name: string, about: string, isOn: boolean, canChange: boolean, page?: string }
/** What someone chose for the rooms, by their ids. */
type Places = { order: readonly string[], out: readonly string[] }
type State = { places: Places }
export const lights = (app: App<State>): View<State> => {
  const all = () => lightsOf(app.home)
  const lampsOn = (lamps: readonly Light[] = app.home.lamps) => lamps.filter(({ level }) => level > 0).length
  const since = () => old(app.home.rooms.map(({ oldSince }) => oldSince).filter(Boolean).toSorted()[0])
  const turnsOver = (target: string, name: string) => on('turnOver', target, `${name} did not change`)
  /** The name opens it, the switch turns it over. */
  const row = ({ target, name, about, isOn, canChange, page = `Light:${target}` }: Row) => html`<li><button class="name" ${opens(page)}><span><b>${name}</b>${about && html`<small>${about}</small>`}</span>${icon('chevron-right')}</button>${canChange && toggle(isOn, name, turnsOver(target, name))}</li>`
  const lampRow = (rooms: number) => (light: Light) => row({
    target: light.name, name: light.label, isOn: light.level > 0, canChange: light.canChange,
    about: [rooms > 1 && all().nameOf(light.room ?? ''), light.isGroup && plural(light.count ?? 0, 'lamp'), stateOf(light)].filter(Boolean).join(', '),
  })
  const deviceRow = ({ name, kind, sign, label, text }: Room['devices'][number]) => (DEVICE_PAGES[kind]
    ? html`<li><button class="name" ${opens(`${DEVICE_PAGES[kind]}:${name}`)}>${icon(sign)}<span><b>${label}</b><small>${text}</small></span>${icon('chevron-right')}</button></li>`
    : html`<li><p class="name">${icon(sign)}<span><b>${label}</b><small>${text}</small></span></p></li>`)
  const roomRow = ({ id, name, lamps, status }: Place) => row({ target: id, name, about: status, isOn: all().levelOf(id) > 0, canChange: id !== GROUND && lamps.some(({ canChange }) => canChange) })

  /** A home without areas is one room, and then its lamps say more. */
  const isOneRoom = () => app.home.places?.length === 1
  const lampTiles = () => app.home.rooms[0].rows.map((light) => ({ id: light.name, name: light.label, lamps: [light], status: stateOf(light), sign: signOf(light.label) ?? 'lightbulb' }))
  const tile = ({ id, name, lamps, status, sign = signOf(id) ?? 'house' }: Place) => {
    const level = all().levelOf(id)
    const canChange = lamps.some(({ canChange: can }) => can)
    return html`<button class="room ${level > 0 && 'on'} ${name.length > LONG_NAME && 'long'}" ${canChange ? turnsOver(id, name) : opens(`Light:${id}`)} ${canChange && html`aria-pressed="${String(level > 0)}"`} ${holds(`Light:${id}`)}>${icon(sign, 76)}<span><b>${name}</b><small>${!canChange ? status : level ? percent(level) : 'Off'}</small></span></button>`
  }
  const { order = [], out = [] }: Partial<Places> = app.kept?.('rooms', (one) => [one.order, one.out].every((ids) => ids.every((id: unknown) => typeof id === 'string'))) ?? {}
  const keep = (places: Places) => { void app.keep('rooms', places); app.set({ places }) }
  /** One that is not there now, like those of an app that is away, keeps what someone chose for it. */
  const inOrder = (ids: readonly string[]) => [...ids, ...app.my.places.order.filter((id) => !ids.includes(id))]
  const moved = (ids: readonly string[], id: string, by: number) => { const [at, others] = [ids.indexOf(id) + by, ids.filter((one) => one !== id)]; return [...others.slice(0, at), id, ...others.slice(at)] }
  const placeRow = ({ id, name, isOut }: { id: string, name: string, isOut: boolean }, i: number, all: readonly object[]) => html`<li><p class="name"><span><b>${name}</b>${isOut && html`<small>Left out</small>`}</span></p>${i > 0 && round('chevron-up', `${name} earlier`, on('moveRoom', `-1 ${id}`))}${i < all.length - 1 ? round('chevron-down', `${name} later`, on('moveRoom', `1 ${id}`)) : html`<i class="round none"></i>`}${toggle(!isOut, name, on('leaveOut', id))}</li>`
  const large = (sign: string, name: string, about: string, act: Html, held: string | null = null) => html`<button class="large" ${act} ${held && holds(held)}><i>${icon(sign, 60)}</i><span><b>${name}</b><small>${about}</small></span></button>`

  return {
    state: { places: { order, out } },
    does: {
      moveRoom: (arg) => { const [by, ...id] = arg.split(' '); keep({ ...app.my.places, order: inOrder(moved((app.home.places ?? []).map((one) => one.id), id.join(' '), Number(by))) }) },
      leaveOut: (id) => { const { order } = app.my.places; const out = (app.home.places ?? []).filter(({ isOut }) => isOut).map((one) => one.id); keep({ order, out: out.includes(id) ? out.filter((one) => one !== id) : [...out, id] }) },
    },
    apps: () => (app.home.rooms.length > 0 ? [['Controls', 'lightbulb']] : []),
    finds: (text) => app.home.rooms.filter(({ name }) => name.toLowerCase().includes(text)).map(({ id, name, status }) => ({ sign: signOf(id) ?? 'house', title: name, about: status, act: opens(`Light:${id}`) })),
    pages: {
      Controls: {
        hasDock: true, isThere: () => app.home.rooms.length > 0,
        draw: () => {
          const { rooms, zones } = app.home
          const { zone, speaker, air } = app.says('climate')
          return html`<div class="sum">${large('lightbulb', 'Lights', lampsOn() ? `${lampsOn()} on` : 'All off', opens(isOneRoom() ? `Light:${rooms[0].id}` : 'Rooms'))}
            ${zone && large('thermometer', 'Heating', zone.current === null ? '' : `${zone.current}°`, zones.length > 1 ? opens('Climate') : opens(`Heat:${zone.name}`))}
            ${air && app.home.air && large('fan', 'Ventilation', air, airSteps(app.home.air), 'Air')}
            ${speaker && large('music', 'Music', speaker.text, opens('Music'))}</div>
          <h2>${isOneRoom() ? 'Lamps' : 'Rooms'}</h2>${since()}
          <div class="tiles" data-scroll="rooms">${(isOneRoom() ? lampTiles() : rooms).map(tile)}</div>`
        },
      },
      Arrange: {
        title: () => 'Change rooms', isThere: () => (app.home.places?.length ?? 0) > 1,
        draw: () => html`<ul class="rows" data-scroll="places">${app.home.places?.map(placeRow)}</ul>`,
      },
      Rooms: {
        isThere: () => app.home.rooms.length > 0,
        aside: () => html`${since()}${(app.home.places?.length ?? 0) > 1 && html`<button class="note" ${opens('Arrange')}>${icon('pencil')}<span>Change</span></button>`}`,
        draw: () => {
          const rows = [app.home.ground.length > 0 && app.home.rooms.length > 1 && { id: GROUND, name: all().nameOf(GROUND) ?? '', lamps: app.home.ground, status: lampsOn(app.home.ground) ? `${plural(lampsOn(app.home.ground), 'lamp')} on` : 'Lights off' }, ...app.home.rooms].filter((one) => one !== false)
          return html`<ul class="rows" data-scroll="rooms">${rows.map(roomRow)}</ul>`
        },
      },
      Light: {
        title: (target) => all().nameOf(target) ?? '',
        isThere: (target) => all().isThere(target),
        aside: since,
        draw: (target) => {
          const { levelOf, lampsOf, canDim, rowsOf, devicesOf, nameOf } = all()
          const [level, lamps, name] = [levelOf(target), lampsOf(target), nameOf(target)]
          const light = app.home.lightNamed(target)
          const rows = [...rowsOf(target).map(lampRow(new Set(rowsOf(target).map(({ room }) => room)).size)), ...devicesOf(target).map(deviceRow), light?.others > 0 && html`<li><p class="name"><span><b>${light.others} more</b><small>Not on this page</small></span></p></li>`].filter(Boolean)
          const fails = `${name} did not change`
          if (!lamps.length) return html`<div class="rows" data-scroll="${target}">${light && html`<h1>${stateOf(light)}</h1>`}<ul>${rows}</ul></div>`
          return html`${canDim(target) ? pillar(level, `light:${target}`, `${name} brightness`, fails) : html`<div class="bulb">${icon('lightbulb', 280)}</div>`}
            <div class="about"><h1>${!level ? 'Off' : canDim(target) ? percent(level) : 'On'}</h1><p>${lamps.length > 1 ? `${lampsOn(lamps)} of ${lamps.length} on` : ''}</p>
              <div class="pills">${LEVELS.filter(([, to]) => canDim(target) || !to || to === 100).map(([text, to]) => pill(canDim(target) || !to ? text : 'On', on('dimTo', `${to} ${target}`, fails), { isDark: level === to }))}</div></div>
            <ul class="rows" data-scroll="${target}">${rows}</ul>`
        },
      },
      Scenes: {
        hasDock: true, isThere: () => app.home.moods.length > 0 || app.home.lamps.length > 0,
        draw: () => {
          const { moods, mood } = app.home
          const scene = (sign: string, name: string, act: Html, isOn: boolean) => html`<button class="room ${isOn && 'on'}" ${act} ${pressed(isOn)}>${icon(sign, 80)}<b>${name}</b></button>`
          return html`<div class="tiles">${moods.map(({ name, icon: sign }) => scene(sign, name, on('setMood', name, `${name} did not start`), mood === name))}
            ${app.home.lamps.length > 0 && scene('log-out', 'Leaving', on('leave', 'start', 'The lamps stay on'), app.leaving !== null)}</div>`
        },
      },
    },
  }
}
