/** The lamps: Controls, the rooms, one room, group or lamp at a time, and the scenes. */
import { levelOfAll, levelsFor } from './things.js'
import { holds, html, icon, old, on, opens, percent, pill, pillar, plural, toggle } from './parts.js'

/** The ground floor counts as one large room. */
export const GROUND = '@ground'
/** A lamp that cannot be dimmed has only these two. */
const LEVELS = [['Off', 0], ['Soft', 30], ['Normal', 60], ['Full', 100]]
const SIGNS = [[/living|sofa/, 'sofa'], [/kitchen/, 'cooking-pot'], [/dining/, 'utensils'], [/hall|entrance|stairs/, 'door-open'], [/bed|guest|kid/, 'bed'], [/bath|shower/, 'bath'], [/office|study|desk/, 'briefcase']]
const signOf = (room) => SIGNS.find(([words]) => words.test(room))?.[1] ?? 'house'

/** What a `target` is: a room, the ground floor, a group or one lamp, each by its name. Pure. */
export const lightsOf = (home) => {
  const roomNamed = (target) => home.rooms.find(({ id }) => id === target)
  /** What gets one order: the lamp or group with that name, or the group that is a whole room. Null for a room or floor with several. */
  const oneFor = (target) => (home.lightNamed(target) ? target : roomNamed(target)?.group ?? null)
  /** Every single lamp once. */
  const lampsOf = (target) => {
    const one = oneFor(target)
    const names = one && home.groups.lampsIn(one)
    return target === GROUND ? home.ground : home.lamps.filter(({ name, room }) => (names ? names.includes(name) : room === target))
  }
  const levelOf = (target) => (oneFor(target) ? home.lightNamed(oneFor(target)).level : levelOfAll(lampsOf(target)))
  const nameOf = (target) => (target === GROUND ? home.ground[0]?.floor?.name ?? 'All lamps' : roomNamed(target)?.name ?? home.lightNamed(target)?.label ?? null)
  const rowsOf = (target) => {
    const names = target === GROUND ? home.groups.among(home.ground.map(({ name }) => name)) : home.groups.isGroup(target) ? home.groups.inGroup(target) : null
    return names ? names.map(home.lightNamed) : roomNamed(target)?.rows ?? []
  }
  return {
    lampsOf, levelOf, nameOf, rowsOf, roomNamed,
    isThere: (target) => (target === GROUND ? home.ground.length > 0 : Boolean(roomNamed(target) ?? home.lightNamed(target))),
    levelsAt: (target, level) => (oneFor(target) ? { [oneFor(target)]: level } : levelsFor(lampsOf(target), level)),
    devicesOf: (target) => roomNamed(target)?.devices ?? [],
    canDim: (target) => lampsOf(target).some(({ isDimmable }) => isDimmable),
  }
}

const stateOf = ({ isThere, level, isDimmable }) => (!isThere ? 'Does not answer' : !level ? 'Off' : isDimmable ? percent(level) : 'On')
const DEVICE_PAGES = { climate: 'Heat', media: 'Music' }

export const lights = (app) => {
  const all = () => lightsOf(app.home)
  const lampsOn = (lamps = app.home.lamps) => lamps.filter(({ level }) => level > 0).length
  const since = () => old(app.home.rooms.map(({ oldSince }) => oldSince).filter(Boolean).toSorted()[0])
  const turnsOver = (target, name) => on('turnOver', target, `${name} did not change`)
  /** The name opens it, the switch turns it over. */
  const row = ({ target, name, about, isOn, canChange, page = `Light:${target}` }) => html`<li><button class="name" ${opens(page)}><span><b>${name}</b>${about && html`<small>${about}</small>`}</span>${icon('chevron-right')}</button>${canChange && toggle(isOn, name, turnsOver(target, name))}</li>`
  const lampRow = (rooms) => (light) => row({
    target: light.name, name: light.label, isOn: light.level > 0, canChange: light.canChange,
    about: [rooms > 1 && all().nameOf(light.room), light.isGroup && plural(light.count, 'lamp'), stateOf(light)].filter(Boolean).join(', '),
  })
  const deviceRow = ({ name, kind, sign, label, text }) => (DEVICE_PAGES[kind]
    ? html`<li><button class="name" ${opens(`${DEVICE_PAGES[kind]}:${name}`)}>${icon(sign)}<span><b>${label}</b><small>${text}</small></span>${icon('chevron-right')}</button></li>`
    : html`<li><p class="name">${icon(sign)}<span><b>${label}</b><small>${text}</small></span></p></li>`)
  const roomRow = ({ id, name, lamps, status }) => row({ target: id, name, about: status, isOn: all().levelOf(id) > 0, canChange: lamps.some(({ canChange }) => canChange) })

  const tile = ({ id, name, lamps, status }) => {
    const level = all().levelOf(id)
    const canChange = lamps.some(({ canChange: can }) => can)
    return html`<button class="room ${level > 0 && 'on'}" ${canChange ? turnsOver(id, name) : opens(`Light:${id}`)} ${canChange && html`aria-pressed="${String(level > 0)}"`} ${holds(`Light:${id}`)}>${icon(signOf(id), 76)}<span><b>${name}</b><small>${!canChange ? status : level ? percent(level) : 'Off'}</small></span></button>`
  }
  const large = (sign, name, about, act) => html`<button class="large" ${act}><i>${icon(sign, 60)}</i><span><b>${name}</b><small>${about}</small></span></button>`

  return {
    apps: () => (app.home.rooms.length > 0 ? [['Controls', 'lightbulb']] : []),
    finds: (text) => app.home.rooms.filter(({ name }) => name.toLowerCase().includes(text)).map(({ id, name, status }) => ({ sign: signOf(id), title: name, about: status, act: opens(`Light:${id}`) })),
    pages: {
      Controls: {
        hasDock: true, isThere: () => app.home.rooms.length > 0, aside: () => html`<p class="hint">Hold for more</p>`,
        draw: () => {
          const { rooms, zones } = app.home
          const { zone, speaker, air } = app.says('climate')
          return html`<div class="sum">${large('lightbulb', 'Lights', lampsOn() ? `${lampsOn()} on` : 'All off', opens('Rooms'))}
            ${zone && large('thermometer', 'Heating', zone.current === null ? '' : `${zone.current}°`, zones.length > 1 ? opens('Climate') : opens(`Heat:${zone.name}`))}
            ${air && large('fan', 'Ventilation', air, opens('Air'))}
            ${speaker && large('music', 'Music', speaker.isPlaying ? 'Playing' : speaker.isOn ? 'Paused' : 'Off', opens('Music'))}</div>
          <h2>Rooms</h2>${since()}
          <div class="tiles" data-turns="Controls">${app.listed('Controls', rooms, 8, (shown) => html`<div>${shown.map(tile)}</div>`)}</div>`
        },
      },
      Rooms: {
        isThere: () => app.home.rooms.length > 0,
        aside: since,
        draw: () => {
          const rows = [app.home.ground.length > 0 && app.home.rooms.length > 1 && { id: GROUND, name: all().nameOf(GROUND), lamps: app.home.ground, status: lampsOn(app.home.ground) ? `${plural(lampsOn(app.home.ground), 'lamp')} on` : 'Lights off' }, ...app.home.rooms].filter(Boolean)
          return html`<div class="rows" data-turns="Rooms">${app.listed('Rooms', rows, 8, (shown) => html`<ul>${shown.map(roomRow)}</ul>`)}</div>`
        },
      },
      Light: {
        title: (target) => all().nameOf(target),
        isThere: (target) => all().isThere(target),
        aside: since,
        draw: (target) => {
          const { levelOf, lampsOf, canDim, rowsOf, devicesOf, nameOf } = all()
          const [level, lamps, name] = [levelOf(target), lampsOf(target), nameOf(target)]
          const light = app.home.lightNamed(target)
          const rows = [...rowsOf(target).map(lampRow(new Set(rowsOf(target).map(({ room }) => room)).size)), ...devicesOf(target).map(deviceRow), light?.others > 0 && html`<li><p class="name"><span><b>${light.others} more</b><small>Not on this page</small></span></p></li>`].filter(Boolean)
          const page = `Light:${target}`
          const fails = `${name} did not change`
          if (!lamps.length) return html`<div class="rows alone" data-turns="${page}">${light && html`<h1>${stateOf(light)}</h1>`}${app.listed(page, rows, 8, (shown) => html`<ul>${shown}</ul>`)}</div>`
          return html`${canDim(target) ? pillar(level, `light:${target}`, `${name} brightness`, fails) : html`<div class="bulb">${icon('lightbulb', 280)}</div>`}
            <div class="about"><h1>${!level ? 'Off' : canDim(target) ? percent(level) : 'On'}</h1><p>${lamps.length > 1 ? (lampsOn(lamps) ? `${lampsOn(lamps)} of ${lamps.length} on` : 'All lamps are off') : ''}</p>
              <div class="pills">${LEVELS.filter(([, to]) => canDim(target) || !to || to === 100).map(([text, to]) => pill(canDim(target) || !to ? text : 'On', on('dimTo', `${to} ${target}`, fails), { isDark: level === to }))}</div></div>
            <div class="rows" data-turns="${page}">${app.listed(page, rows, 5, (shown) => html`<ul>${shown}</ul>`)}</div>`
        },
      },
      Scenes: {
        hasDock: true, isThere: () => app.home.moods.length > 0 || app.home.lamps.length > 0,
        draw: () => {
          const { moods, mood } = app.home
          const scene = (sign, name, about, act, isOn) => html`<button class="room ${isOn && 'on'}" ${act} aria-pressed="${String(isOn)}">${icon(sign, 80)}<span><b>${name}</b><small>${about}</small></span></button>`
          return html`<div class="tiles"><div>${moods.map(({ name, icon: sign }) => scene(sign, name, name === 'Off' ? all().nameOf(GROUND) : mood === name ? 'On now' : '', on('setMood', name, `${name} did not start`), mood === name))}
            ${app.home.lamps.length > 0 && scene('log-out', 'Leaving', 'Whole home off', on('leave', 'start', 'The lamps stay on'), app.leaving !== null)}</div></div>`
        },
      },
    },
  }
}
