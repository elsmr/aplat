/** What is not a lamp: heating, ventilation and music. */
import { actOn, degreesOf, html, icon, old, on, opens, option, percent, pill, pillar, rest, round, stepper, tabs } from './parts.js'

const WARM = { least: 10, most: 25, step: 0.5, usual: 20 }
/** What `mode` can be, in words. */
const HEATING = { auto: 'Auto', comfort: 'Comfort', eco: 'Eco' }
const STRENGTHS = { low: 'Low', medium: 'Medium', high: 'High' }
/** In the order in which a tap goes through them. */
const AIR = { auto: 'Auto', ...STRENGTHS, away: 'Away' }
const MINUTES = [15, 30, 60]
/** Home Assistant may be away just when the ventilation has to go back. */
const AGAIN = 30_000
const HEAT_FAILS = 'The heating did not change'
const AIR_FAILS = 'The ventilation did not change'

/** The next temperature, in steps, and never colder or warmer than is sensible. */
export const warmer = ({ target }, by) => Math.min(WARM.most, Math.max(WARM.least, Math.round(((target ?? WARM.usual) + by * WARM.step) / WARM.step) * WARM.step))
export const heatStepper = (zone) => zone.canSet && stepper(zone.target === null ? 'Off' : degreesOf(zone.target), actOn(zone.name, 'set', warmer(zone, -1), HEAT_FAILS), actOn(zone.name, 'set', warmer(zone, 1), HEAT_FAILS))
/** What a tap makes of it. */
export const nextAir = ({ mode, modes }) => { const all = Object.keys(AIR).filter((one) => modes.includes(one)); return all[(all.indexOf(mode) + 1) % all.length] }
/** A tile or a row steps through the strengths. Without any it opens the page. */
export const airSteps = (air) => (air.modes.length > 1 ? actOn(air.name, 'mode', nextAir(air), AIR_FAILS) : opens('Air'))
const strengthOf = (mode) => Object.keys(STRENGTHS).indexOf(mode) + 1
export const airBars = ({ mode }) => html`<span class="bars">${Object.keys(STRENGTHS).map((_, i) => html`<i class="${i < strengthOf(mode) && 'full'}"></i>`)}</span>`

const dial = ({ current, target }) => {
  const [least, most] = [WARM.least, WARM.most]
  const turn = (warmth) => (Math.min(most, Math.max(least, warmth)) - least) / (most - least) * 270 - 225
  const spot = (warmth, far) => { const angle = turn(warmth) * Math.PI / 180; return [420 + far * Math.cos(angle), 420 + far * Math.sin(angle)].map((one) => one.toFixed(1)) }
  const arc = (from, to) => html`M${spot(from, 360).join(' ')}A360 360 0 ${turn(to) - turn(from) > 180 ? 1 : 0} 1 ${spot(to, 360).join(' ')}`
  const [x, y] = target === null ? [] : spot(target, 360)
  const ring = `M${spot(least, 382).join(' ')}A382 382 0 1 1 ${spot(most, 382).join(' ')}A22 22 0 0 1 ${spot(most, 338).join(' ')}A338 338 0 1 0 ${spot(least, 338).join(' ')}A22 22 0 0 1 ${spot(least, 382).join(' ')}Z`
  const [nowX, nowY] = current === null ? [] : spot(current, 300)
  return html`<div class="dial">${rest(ring)}<svg width="840" height="780" role="img" aria-label="Heating">
    ${target !== null && html`<path d="${arc(least, target)}" fill="none" stroke="#000" stroke-width="44" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="44" fill="#fff" stroke="#000" stroke-width="7"/>`}
    ${current !== null && html`<circle cx="${nowX}" cy="${nowY}" r="11"/>`}
    <text class="aim" x="420" y="450">${target === null ? 'Off' : degreesOf(target)}</text>${current !== null && html`<text class="now" x="420" y="540">Now ${current}°</text>`}</svg></div>`
}

export const climate = (app) => {
  const zoneNamed = (name) => app.home.zones.find((one) => one.name === name)
  /** The one that someone chose, else what plays music. */
  const speaker = () => { const { speakers } = app.home; const music = speakers.filter(({ isTv }) => !isTv); return speakers.find((one) => one.name === app.my.speaker) ?? music.find((one) => one.isPlaying) ?? music.find((one) => one.isOn) ?? speakers[0] ?? null }
  const airText = () => { const { mode, isOn } = app.home.air; return mode ? AIR[mode] : isOn ? 'On' : 'Off' }
  const airTabs = () => { const { name, mode, modes } = app.home.air; return modes.length > 0 && tabs(Object.keys(AIR).filter((one) => modes.includes(one)), mode, (one) => actOn(name, 'mode', one, AIR_FAILS), (one) => AIR[one]) }
  const now = ({ current }) => (current === null ? '' : `Now ${current}°`)
  /** Someone may have chosen something else just now. */
  const minutesLeft = () => app.my.airUntil && app.home.air.mode === 'high' && Math.max(1, Math.ceil((app.my.airUntil.end - Date.now()) / 60_000))
  const leftText = () => minutesLeft() && `${minutesLeft()} min more`
  return {
    state: { airUntil: app.kept?.('air', ({ end, before, minutes }) => [end, minutes].every(Number.isFinite) && before in AIR) ?? null, speaker: null, isEnding: false },
    apps: () => [(app.home.zones.length > 0 || app.home.air) && ['Climate', 'thermometer'], app.home.speakers.length > 0 && ['Music', 'music']].filter(Boolean),
    /** For the dock, the tiles and Controls. */
    says: () => ({ zone: app.home.zones.find(({ room }) => /^living/i.test(room)) ?? app.home.zones[0] ?? null, speaker: speaker(), air: app.home.air && airText() }),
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
          return await app.act(name, 'mode', 'high')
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
            ${one.modes.length > 0 && tabs(Object.keys(HEATING).filter((mode) => one.modes.includes(mode)), one.mode, (mode) => actOn(one.name, 'mode', mode, HEAT_FAILS), (mode) => HEATING[mode])}</li>`
          return html`<ul class="zones" data-scroll="zones">${zones.map(zone)}
            ${air && html`<li><button class="zone" ${opens('Air')}><span><b>Ventilation</b><small>${old(air.oldSince) || (air.isThere ? leftText() : 'Does not answer')}</small></span>${icon('chevron-right', 64)}</button>${airTabs()}</li>`}</ul>`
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
            <div class="about" data-scroll="${name}">${old(zone.oldSince)}${modes.map((mode) => option(HEATING[mode], '', zone.mode === mode, actOn(name, 'mode', mode, HEAT_FAILS)))}
              ${others.length > 0 && html`<h2>Other rooms</h2>${others.map((one) => html`<button class="other" ${opens(`Heat:${one.name}`)}><span>${one.label}</span><span>${one.current === null ? '' : `${one.current}°`}${icon('chevron-right')}</span></button>`)}`}</div>`
        },
      },
      Air: {
        title: () => 'Ventilation', isThere: () => app.home.air !== null,
        draw: () => {
          const { name, mode, modes, isThere, oldSince } = app.home.air
          const strengths = Object.keys(STRENGTHS).filter((one) => modes.includes(one)).toReversed()
          return html`<div class="strengths">${strengths.map((one) => html`<button class="${strengthOf(mode) >= strengthOf(one) && 'full'}" ${actOn(name, 'mode', one, AIR_FAILS)} aria-pressed="${String(mode === one)}">${STRENGTHS[one]}</button>`)}</div>
            <div class="about"><h1>${airText()}</h1><p>${old(oldSince) || (!isThere ? 'Does not answer' : leftText())}</p>
              ${['auto', 'away'].filter((one) => modes.includes(one)).map((one) => option(AIR[one], '', mode === one, actOn(name, 'mode', one, AIR_FAILS)))}
              ${modes.includes('high') && html`<h2>High for a while</h2><div class="pills">${MINUTES.map((minutes) => pill(`${minutes} min`, on('airFor', minutes, AIR_FAILS), { isDark: Boolean(minutesLeft()) && app.my.airUntil.minutes === minutes }))}</div>`}</div>`
        },
      },
      Music: {
        isThere: () => app.home.speakers.length > 0,
        opened: (name) => { if (name) app.set({ speaker: name }) },
        draw: () => {
          const { speakers } = app.home
          const shown = speaker()
          const { name, isPlaying, isOn, text, title, volume, can, oldSince } = shown
          const button = (what, words, sign, isDark = false) => can[what] && pill(words, actOn(name, what, true, `${shown.label} did not change`), { sign, isDark })
          /** Something that has no level can still go up and down. */
          const steps = [['volume_up', 'Louder', 'plus'], ['volume_down', 'Softer', 'minus']].filter(([what]) => can[what])
          const isAsleep = can.on && !isOn
          return html`${volume !== null && can.volume ? html`${pillar(volume, `volume:${name}`, 'Volume', 'The volume did not change')}<p class="under">${percent(volume)}</p>`
            : steps.length && !isAsleep ? html`<div class="strengths louder">${steps.map(([what, label, sign]) => html`<button aria-label="${label}" ${actOn(name, what, true, 'The volume did not change')}>${icon(sign, 140)}</button>`)}</div><p class="under">Volume</p>`
              : html`<div class="bulb">${icon(shown.isTv ? 'tv' : 'speaker', 280)}</div>`}
            <div class="about" data-scroll="${name}"><h1>${(isOn && title) || text}</h1><p>${old(oldSince) || [shown.label, isOn && title && text.toLowerCase()].filter(Boolean).join(', ')}</p>
              <div class="pills">${isAsleep ? button('on', 'On', 'power', true) : [!isPlaying && button('play', 'Play', 'play', true), (isPlaying || text === 'On') && button('pause', 'Pause', 'pause', isPlaying), button('next', 'Next', 'skip-forward'), isOn && button('off', 'Off', 'power')]}</div>
              ${speakers.length > 1 && html`<div class="where">${speakers.map((one) => option(one.label, one.isOn ? one.title ?? one.text : '', one === shown, on('chooseSpeaker', one.name)))}</div>`}</div>`
        },
      },
    },
  }
}
