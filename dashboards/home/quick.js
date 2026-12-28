/** Quick settings: tiles that someone chooses for this screen. */
import { airBars, airSteps, heatStepper } from './climate.js'
import { GROUND, lightsOf } from './lights.js'
import { QUIET } from './screen.js'
import { actOn, degreesOf, TIMER_FAILS, goes, html, holds, icon, on, opens, percent, pill, round } from './parts.js'

const [ACROSS, DOWN] = [4, 4]
const USUAL_MINUTES = 10
const USUAL = ['heat*', 'air*', 'light:living', 'light:kitchen', 'music', 'timer', 'quiet', 'clean', 'energy', 'leave']
/** So many tiles that can be added stand next to each other. */
const FREE = 3

/** In letters. A longer name is smaller, and next to a wide stepper it leaves no place for more. */
const [LONG_NAME, LONG_ZONE] = [10, 8]

/** A wide tile has a `*` at the end, so that a list of words is all there is to keep. */
const isWide = (tile) => tile.endsWith('*')
const idOf = (tile) => tile.replace(/\*$/, '')
/** A wide tile never breaks over two rows. */
export const rowsOf = (tiles) => Math.ceil(tiles.reduce((at, one) => at + (!isWide(one) ? 1 : at % ACROSS === ACROSS - 1 ? 3 : 2), 0) / ACROSS)
const fits = (tiles) => rowsOf(tiles) <= DOWN
/** What a change of the tiles gives, or the same when there is no place for it. */
export const changed = {
  add: (tiles, id) => (fits([...tiles, id]) ? [...tiles, id] : tiles),
  remove: (tiles, at) => tiles.filter((_, i) => i !== at),
  widen: (tiles, at) => { const next = tiles.map((one, i) => (i !== at ? one : isWide(one) ? idOf(one) : `${one}*`)); return fits(next) ? next : tiles },
  move: (tiles, at, by) => {
    const to = at + by
    if (to < 0 || to >= tiles.length) return tiles
    const rest = tiles.filter((_, i) => i !== at)
    const next = [...rest.slice(0, to), tiles[at], ...rest.slice(to)]
    return fits(next) ? next : tiles
  },
}

/** `next` is what became of `shown`. What this home does not have now stays behind the tile that it stood behind. */
export const withAway = (before, shown, next) => {
  const has = (tiles, one) => tiles.some((other) => idOf(other) === idOf(one))
  return before.reduce((all, one, i) => {
    if (has(shown, one) || has(all, one)) return all
    const leader = before.slice(0, i).findLast((other) => has(all, other))
    const at = leader ? all.findIndex((other) => idOf(other) === idOf(leader)) + 1 : 0
    return [...all.slice(0, at), one, ...all.slice(at)]
  }, next)
}

export const quick = (app) => {
  const lamps = () => lightsOf(app.home)
  const light = (target, sign) => {
    const [level, name] = [lamps().levelOf(target), lamps().nameOf(target)]
    return { sign, name, text: level ? percent(level) : 'Off', isOn: level > 0, act: on('turnOver', target, `${name} did not change`), page: `Light:${target}` }
  }
  const zone = (one, isMain) => ({ sign: isMain ? 'heater' : 'thermometer', name: isMain ? 'Heating' : one.label, text: [one.target === null ? 'Off' : degreesOf(one.target), one.current !== null && `now ${one.current}°`].filter(Boolean).join(', '), wide: `${one.label}${one.current === null || one.label.length > LONG_ZONE ? '' : ` ${one.current}°`}`, more: heatStepper(one), act: opens(`Heat:${one.name}`), page: `Heat:${one.name}` })
  /** Every tile that this home can have, by its id. */
  const known = () => {
    const { rooms, zones, air, ground, lamps: all, energy } = app.home
    const { zone: main, speaker, air: airText } = app.says('climate')
    const [timer] = app.timers
    const { isQuiet } = app.says('screen')
    return Object.fromEntries([
      ...zones.map((one) => [one === main ? 'heat' : `heat:${one.name}`, zone(one, one === main)]),
      air && ['air', { sign: 'fan', name: 'Ventilation', text: airText, aside: airBars(air), act: airSteps(air), page: 'Air' }],
      ...rooms.filter(({ lamps: own }) => own.some(({ canChange }) => canChange)).map(({ id }) => [`light:${id}`, light(id, /^living/i.test(id) ? 'lamp' : 'lightbulb')]),
      ground.length > 0 && rooms.length > 1 && [`light:${GROUND}`, { ...light(GROUND, 'house'), act: opens(`Light:${GROUND}`) }],
      speaker && ['music', { sign: 'music', name: 'Music', text: (speaker.isPlaying && speaker.title) || speaker.text, isOn: speaker.isPlaying, page: 'Music',
        act: speaker.isPlaying && speaker.can.pause ? actOn(speaker.name, 'pause', true, 'The music did not stop') : !speaker.isPlaying && speaker.can.play ? actOn(speaker.name, 'play', true, 'The music did not start') : opens('Music') }],
      ['timer', timer ? { sign: 'timer', name: 'Timer', text: app.timerText(timer), isOn: true, act: on('stopTimer', timer.end), page: 'Clock' } : { sign: 'timer', name: 'Timer', text: `${USUAL_MINUTES} min`, act: on('addTimer', USUAL_MINUTES, TIMER_FAILS), page: 'Clock' }],
      ['quiet', isQuiet ? { sign: 'bell-off', name: 'Messages', text: QUIET, isOn: true, act: on('toggleQuiet'), page: 'Quiet' } : { sign: 'bell', name: 'Messages', text: 'Shown', act: on('toggleQuiet'), page: 'Quiet' }],
      app.aplat?.clean && ['clean', { sign: 'brush-cleaning', name: 'Clean', text: 'Screen', act: on('clean') }],
      energy && ['energy', { sign: 'zap', name: 'Energy', text: app.says('energy')?.title ?? '', act: opens('Energy'), page: 'Energy' }],
      all.length > 0 && ['leave', { sign: 'log-out', name: 'Leaving', text: 'Whole home', act: on('leave', 'start', 'The lamps stay on'), page: 'Scenes' }],
    ].filter(Boolean))
  }
  /** Without what this home does not have now. That stays kept, for when it is back. */
  /** A home that says its rooms itself has the first two that are lit in the place of ours. */
  const usual = () => {
    const [first, second] = app.home.places ? app.home.rooms.filter(({ lamps: own }) => own.length > 0).toSorted((a, b) => /^living/i.test(b.id) - /^living/i.test(a.id)) : []
    const own = { 'light:living': first, 'light:kitchen': second }
    return USUAL.map((one) => (own[one] ? `light:${own[one].id}` : one))
  }
  const chosen = () => app.my.tiles ?? usual()
  const shown = () => { const all = known(); return chosen().filter((one) => idOf(one) in all).reduce((some, one) => (fits([...some, one]) ? [...some, one] : some), []) }
  const keep = (tiles, picked = app.my.picked) => {
    const all = withAway(chosen(), shown(), tiles)
    app.keep('tiles', all)
    app.set({ tiles: all, picked })
  }
  const inside = ({ sign, name, text }) => html`${icon(sign, 64)}<b>${name}</b><span>${text}</span>`
  const tile = (saved, i) => {
    const one = known()[idOf(saved)]
    const wide = isWide(saved) ? 'wide' : one.name.length > LONG_NAME && 'long'
    if (app.my.isEditing) return html`<button class="tile ${wide} ${app.my.picked === i && 'picked'}" ${on('pick', i)}>${inside(one)}</button>`
    const held = one.page && holds(one.page)
    if (isWide(saved) && one.more) return html`<div class="tile wide" ${held}><button ${one.act}>${inside({ ...one, text: one.wide ?? one.text })}</button>${one.more}</div>`
    return html`<button class="tile ${wide} ${one.isOn && 'on'}" ${one.act} ${held}>${inside(one)}${isWide(saved) && one.aside}</button>`
  }
  const editing = (tiles) => {
    const { picked } = app.my
    const all = known()
    const from = app.my.from
    const free = Object.keys(all).filter((id) => !tiles.some((one) => idOf(one) === id) && fits([...tiles, id]))
    return html`<div class="change">${picked !== null && html`<div class="pills">${pill('Earlier', on('move', -1), { sign: 'chevron-left' })}${pill('Later', on('move', 1), { sign: 'chevron-right' })}${pill(isWide(tiles[picked]) ? 'Smaller' : 'Wider', on('widen'), { sign: 'rectangle-horizontal' })}${pill('Remove', on('remove'), { sign: 'x' })}</div>`}${pill('Done', on('edit'), { isDark: true })}</div>
      <div class="free pills">${free.slice(from, from + FREE).map((id) => pill(all[id].name === 'Heating' ? 'Heating' : id.startsWith('heat:') ? `${all[id].name} heating` : all[id].name, on('add', id), { sign: 'plus' }))}${free.length > FREE && round('chevron-right', 'More tiles', on('more', from + FREE < free.length ? from + FREE : 0))}</div>`
  }
  return {
    state: { tiles: app.kept?.('tiles', (tiles) => tiles.every((one) => typeof one === 'string')) ?? null, isEditing: false, picked: null, from: 0 },
    apps: () => [['Quick', 'sliders-horizontal']],
    does: {
      edit: () => app.set({ isEditing: !app.my.isEditing, picked: null }),
      pick: (at) => app.set({ picked: app.my.picked === Number(at) ? null : Number(at) }),
      more: (from) => app.set({ from: Number(from) }),
      add: (id) => { app.set({ from: 0 }); keep(changed.add(shown(), id)) },
      remove: () => keep(changed.remove(shown(), app.my.picked), null),
      widen: () => keep(changed.widen(shown(), app.my.picked)),
      move: (by) => { const next = changed.move(shown(), app.my.picked, Number(by)); keep(next, app.my.picked + (next.join() === shown().join() ? 0 : Number(by))) },
      clean: () => app.aplat.clean(),
      toggleQuiet: () => app.do('quiet', app.says('screen').isQuiet ? 'off' : 'on'),
    },
    pages: {
      Quick: {
        title: () => (app.my.isEditing ? 'Change tiles' : 'Quick settings'),
        opened: () => app.set({ isEditing: false, picked: null }),
        draw: () => {
          const tiles = shown()
          return html`<div class="tiles">${tiles.map(tile)}</div>${app.my.isEditing ? editing(tiles) : html`<div class="change">${pill('Change tiles', on('edit'), { sign: 'pencil' })}${app.home.rooms.length > 0 && pill('All controls', goes('Controls'), { sign: 'lightbulb' })}</div>`}`
        },
      },
    },
  }
}
