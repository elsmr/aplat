/** What is not a lamp: heating, ventilation and music. */
import { actOn, degreesOf, html, icon, old, on, opens, option, percent, pill, pillar, round, stepper, tabs } from './parts.js'

const WARM = { least: 10, most: 25, step: 0.5, usual: 20 }
/** What `mode` can be, in words, and what it does. */
const HEATING = { auto: ['Auto', 'Follows the plan of the house'], comfort: ['Comfort', 'Until you change it'], eco: ['Eco', 'While nobody is there'] }
const STRENGTHS = { low: 'Low', medium: 'Medium', high: 'High' }
const AIR = { auto: ['Auto', 'More when it is humid'], ...Object.fromEntries(Object.entries(STRENGTHS).map(([mode, name]) => [mode, [name]])), away: ['Away', 'As little as possible'] }
const MINUTES = [15, 30, 60]
/** Home Assistant may be away just when the ventilation has to go back. */
const AGAIN = 30_000
const HEAT_FAILS = 'The heating did not change'
const AIR_FAILS = 'The ventilation did not change'
const MUSIC_FAILS = 'The music did not change'

/** The next temperature, in steps, and never colder or warmer than is sensible. */
export const warmer = ({ target }, by) => Math.min(WARM.most, Math.max(WARM.least, Math.round(((target ?? WARM.usual) + by * WARM.step) / WARM.step) * WARM.step))
export const heatStepper = (zone) => zone.canSet && stepper(zone.target === null ? 'Off' : degreesOf(zone.target), actOn(zone.name, 'set', warmer(zone, -1), HEAT_FAILS), actOn(zone.name, 'set', warmer(zone, 1), HEAT_FAILS))
/** One step less or more air. From Auto it begins in the middle. */
export const stronger = ({ mode, modes }, by) => {
  const all = ['away', ...Object.keys(STRENGTHS)].filter((one) => modes.includes(one))
  const at = all.indexOf(mode)
  return at < 0 ? all[Math.min(all.length - 1, Math.max(0, all.indexOf('medium') + (by < 0 ? -1 : 0)))] : all[Math.min(all.length - 1, Math.max(0, at + by))]
}
const strengthOf = (mode) => Object.keys(STRENGTHS).indexOf(mode) + 1
const bars = (mode) => html`<span class="bars">${Object.keys(STRENGTHS).map((_, i) => html`<i class="${i < strengthOf(mode) && 'full'}"></i>`)}</span>`
export const airStepper = (air) => air.modes.length > 1 && stepper(bars(air.mode), actOn(air.name, 'mode', stronger(air, -1), AIR_FAILS), actOn(air.name, 'mode', stronger(air, 1), AIR_FAILS))

const dial = ({ current, target }) => {
  const [least, most] = [WARM.least, WARM.most]
  const turn = (warmth) => (Math.min(most, Math.max(least, warmth)) - least) / (most - least) * 270 - 225
  const spot = (warmth, far) => { const angle = turn(warmth) * Math.PI / 180; return [420 + far * Math.cos(angle), 420 + far * Math.sin(angle)].map((one) => one.toFixed(1)) }
  const arc = (from, to) => html`M${spot(from, 360).join(' ')}A360 360 0 ${turn(to) - turn(from) > 180 ? 1 : 0} 1 ${spot(to, 360).join(' ')}`
  const [x, y] = target === null ? [] : spot(target, 360)
  const [nowX, nowY] = current === null ? [] : spot(current, 300)
  return html`<svg class="dial" width="840" height="780" role="img" aria-label="Heating"><path d="${arc(least, most)}" fill="none" stroke="#000" stroke-width="5" stroke-linecap="round"/>
    ${target !== null && html`<path d="${arc(least, target)}" fill="none" stroke="#000" stroke-width="44" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="44" fill="#fff" stroke="#000" stroke-width="7"/>`}
    ${current !== null && html`<circle cx="${nowX}" cy="${nowY}" r="11"/>`}
    <text class="aim" x="420" y="450">${target === null ? 'Off' : degreesOf(target)}</text>${current !== null && html`<text class="now" x="420" y="540">Now ${current}°</text>`}</svg>`
}

export const climate = (app) => {
  const zoneNamed = (name) => app.home.zones.find((one) => one.name === name)
  /** The one that someone chose, else what plays music. */
  const speaker = () => { const { speakers } = app.home; const music = speakers.filter(({ isTv }) => !isTv); return speakers.find((one) => one.name === app.my.speaker) ?? music.find((one) => one.isPlaying) ?? music.find((one) => one.isOn) ?? speakers[0] ?? null }
  const airText = () => { const { mode, isOn } = app.home.air; return mode ? AIR[mode][0] : isOn ? 'On' : 'Off' }
  const airTabs = () => { const { name, mode, modes } = app.home.air; return modes.length > 0 && tabs(Object.keys(AIR).filter((one) => modes.includes(one)), mode, (one) => actOn(name, 'mode', one, AIR_FAILS), (one) => AIR[one][0]) }
  const now = ({ current }) => (current === null ? '' : `Now ${current}°`)
  /** Someone may have chosen something else just now. */
  const minutesLeft = () => app.my.airUntil && app.home.air.mode === 'high' && Math.max(1, Math.ceil((app.my.airUntil.end - Date.now()) / 60_000))
  const places = () => (app.home.air ? 4 : 5)
  return {
    state: { airUntil: app.kept?.('air', ({ end, before, minutes }) => [end, minutes].every(Number.isFinite) && before in AIR) ?? null, speaker: null, isEnding: false },
    apps: () => [(app.home.zones.length > 0 || app.home.air) && ['Climate', 'thermometer'], app.home.speakers.length > 0 && ['Music', 'music']].filter(Boolean),
    /** For the dock, the tiles and Controls. */
    says: () => ({ zone: app.home.zones.find(({ name }) => name.startsWith('living.')) ?? app.home.zones[0] ?? null, speaker: speaker(), air: app.home.air && airText() }),
    does: {
      chooseSpeaker: (name) => app.set({ speaker: name }),
      /** High for some minutes, then what it was. It is kept, so that a page that starts again still ends it. */
      airFor: async (minutes) => {
        const { name, mode } = app.home.air
        const before = app.my.airUntil?.before ?? (mode === 'high' ? 'auto' : mode ?? 'auto')
        const airUntil = { end: Date.now() + Number(minutes) * 60_000, before, minutes: Number(minutes) }
        app.set({ airUntil })
        try {
          await app.keep('air', airUntil)
          await app.act(name, 'mode', 'high')
        } catch (error) {
          app.keep('air', null)
          app.set({ airUntil: null })
          throw error
        }
      },
    },
    everySecond: () => {
      const { airUntil } = app.my
      const { air } = app.home
      if (!airUntil || !air || air.oldSince) return
      const isOver = airUntil.end <= Date.now()
      if (!isOver && (air.mode === 'high' || airUntil.end - Date.now() > airUntil.minutes * 60_000 - 20_000)) return
      const forget = () => { app.keep('air', null); app.set({ airUntil: null }) }
      if (!isOver || air.mode !== 'high') return forget()
      if (app.my.isEnding) return
      app.set({ isEnding: true })
      app.act(air.name, 'mode', airUntil.before).then(forget, () => {}).finally(() => setTimeout(() => app.set({ isEnding: false }), AGAIN))
    },
    pages: {
      Climate: {
        isThere: () => app.home.zones.length > 0 || app.home.air !== null,
        draw: () => {
          const { zones, air } = app.home
          const zone = (one) => html`<li><button class="zone" ${opens(`Heat:${one.name}`)}><span><b>${one.label}</b><small>${old(one.oldSince) || (one.isThere ? now(one) : 'Does not answer')}</small></span><strong>${one.target === null ? 'Off' : degreesOf(one.target)}</strong>${icon('chevron-right', 64)}</button>
            ${one.modes.length > 0 && tabs(Object.keys(HEATING).filter((mode) => one.modes.includes(mode)), one.mode, (mode) => actOn(one.name, 'mode', mode, HEAT_FAILS), (mode) => HEATING[mode][0])}</li>`
          return html`<div class="zones" data-turns="Climate">${app.listed('Climate', zones, places(), (shown) => html`<ul>${shown.map(zone)}</ul>`)}</div>
            ${air && html`<div class="zones air"><ul><li><button class="zone" ${opens('Air')}><span><b>Ventilation</b><small>${old(air.oldSince) || (air.isThere ? 'The whole house' : 'Does not answer')}</small></span>${icon('chevron-right', 64)}</button>${airTabs()}</li></ul></div>`}`
        },
      },
      Heat: {
        title: (name) => `Heating, ${zoneNamed(name).label}`,
        isThere: (name) => zoneNamed(name) !== undefined,
        draw: (name) => {
          const zone = zoneNamed(name)
          const others = app.home.zones.filter((one) => one !== zone)
          const modes = Object.keys(HEATING).filter((mode) => zone.modes.includes(mode))
          return html`${dial(zone)}${zone.canSet && html`<div class="steps">${round('minus', 'Colder', actOn(name, 'set', warmer(zone, -1), HEAT_FAILS))}${round('plus', 'Warmer', actOn(name, 'set', warmer(zone, 1), HEAT_FAILS))}</div>`}
            <div class="about">${old(zone.oldSince)}${modes.map((mode) => option(...HEATING[mode], zone.mode === mode, actOn(name, 'mode', mode, HEAT_FAILS)))}
              ${others.length > 0 && html`<h2>Other rooms</h2>${others.slice(0, modes.length ? 5 : 8).map((one) => html`<button class="other" ${opens(`Heat:${one.name}`)}><span>${one.label}</span><span>${one.current === null ? '' : `${one.current}°`}${icon('chevron-right')}</span></button>`)}`}</div>`
        },
      },
      Air: {
        title: () => 'Ventilation', isThere: () => app.home.air !== null,
        draw: () => {
          const { name, mode, modes, isThere, oldSince } = app.home.air
          const strengths = Object.keys(STRENGTHS).filter((one) => modes.includes(one)).toReversed()
          return html`<div class="strengths">${strengths.map((one) => html`<button class="${strengthOf(mode) >= strengthOf(one) && 'full'}" ${actOn(name, 'mode', one, AIR_FAILS)} aria-pressed="${String(mode === one)}">${STRENGTHS[one]}</button>`)}</div>
            <div class="about"><h1>${airText()}</h1><p>${old(oldSince) || (!isThere ? 'Does not answer' : minutesLeft() ? `${minutesLeft()} min more` : 'The whole house')}</p>
              ${['auto', 'away'].filter((one) => modes.includes(one)).map((one) => option(...AIR[one], mode === one, actOn(name, 'mode', one, AIR_FAILS)))}
              ${modes.includes('high') && html`<h2>High for a while</h2><div class="pills">${MINUTES.map((minutes) => pill(`${minutes} min`, on('airFor', minutes, AIR_FAILS), { isDark: Boolean(minutesLeft()) && app.my.airUntil.minutes === minutes }))}</div>`}</div>`
        },
      },
      Music: {
        isThere: () => app.home.speakers.length > 0,
        opened: (name) => { if (name) app.set({ speaker: name }) },
        draw: () => {
          const { speakers } = app.home
          const shown = speaker()
          const { isPlaying, isOn, title, volume, can, oldSince } = shown
          return html`${volume !== null && can.volume ? html`${pillar(volume, `volume:${shown.name}`, 'Volume', 'The volume did not change')}<p class="under">Volume ${percent(volume)}</p>` : html`<div class="bulb">${icon(shown.isTv ? 'tv' : 'speaker', 280)}</div>`}
            <div class="about"><h1>${(isOn && title) || (isPlaying ? 'Playing' : isOn ? 'Paused' : 'Off')}</h1><p>${old(oldSince) || `${isOn && title && !isPlaying ? 'Paused, on' : 'On'} ${shown.label}`}</p>
              <div class="pills">${isPlaying ? can.pause && pill('Pause', actOn(shown.name, 'pause', true, MUSIC_FAILS), { sign: 'pause', isDark: true }) : can.play && pill('Play', actOn(shown.name, 'play', true, MUSIC_FAILS), { sign: 'play', isDark: true })}${can.next && pill('Next', actOn(shown.name, 'next', true, MUSIC_FAILS), { sign: 'skip-forward' })}</div>
              ${speakers.length > 1 && html`<h2>Where</h2>${speakers.slice(0, 5).map((one) => option(one.label, one.isOn ? one.title ?? (one.isPlaying ? 'Playing' : 'Paused') : '', one === shown, on('chooseSpeaker', one.name)))}`}</div>`
        },
      },
    },
  }
}
