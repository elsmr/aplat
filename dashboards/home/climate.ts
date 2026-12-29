/** What is not a lamp: heating, ventilation and music. */
import { actOn, degreesOf, html, icon, old, on, opens, option, percent, pill, pillar, rest, round, stepper, tabs } from './parts.ts'
import type { Air, Zone } from './things.ts'
import type { App, Says, View } from './views.ts'

const WARM = { least: 10, most: 25, step: 0.5, usual: 20 }
/** What `mode` can be, in words. */
const HEATING: Readonly<Record<string, string>> = { auto: 'Auto', comfort: 'Comfort', eco: 'Eco' }
const STRENGTHS: Readonly<Record<string, string>> = { low: 'Low', medium: 'Medium', high: 'High' }
const AIR: Readonly<Record<string, string>> = { auto: 'Auto', ...STRENGTHS, away: 'Away' }
const MINUTES = [15, 30, 60]
/** Home Assistant may be away just when the ventilation has to go back. */
const AGAIN = 30_000
const HEAT_FAILS = 'The heating did not change'
const AIR_FAILS = 'The ventilation did not change'

/** How the ventilation blows. */
type Blow = { mode: string | null, modes: readonly string[], speed?: number | null, speeds: readonly number[] }
/** Something to ask of the ventilation. */
type Choice = { what: string, value: string | number, text: string }

/** The next temperature, in steps, and never colder or warmer than is sensible. */
export const warmer = ({ target }: Pick<Zone, 'target'>, by: number) => Math.min(WARM.most, Math.max(WARM.least, Math.round(((target ?? WARM.usual) + by * WARM.step) / WARM.step) * WARM.step))
export const heatStepper = (zone: Zone) => zone.canSet && stepper(zone.target === null ? 'Off' : degreesOf(zone.target), actOn(zone.name, 'set', warmer(zone, -1), HEAT_FAILS), actOn(zone.name, 'set', warmer(zone, 1), HEAT_FAILS))
const named = (words: Readonly<Record<string, string>>, modes: readonly string[]): readonly Choice[] => Object.keys(words).filter((one) => modes.includes(one)).map((value) => ({ what: 'mode', value, text: words[value] }))
/** From soft to strong: its speeds, or the words for them. */
const strengthsOf = ({ modes, speeds }: Blow): readonly Choice[] => (speeds.length ? speeds.map((value) => ({ what: 'speed', value, text: percent(value) })) : named(STRENGTHS, modes))
/** In the order in which a tap goes through them. */
const choicesOf = (air: Blow) => [...named({ auto: AIR.auto }, air.modes), ...strengthsOf(air), ...named({ away: AIR.away }, air.modes)]
/** A speed in between belongs to the next one up. */
const isAt = ({ mode, speed, speeds }: Blow, { what, value }: Choice) => (what === 'mode' ? mode === value : !['auto', 'away'].includes(mode ?? '') && speed != null && speed > 0 && speeds.find((one) => speed <= one) === value)
const chosenIn = (all: readonly Choice[], air: Blow) => all.findIndex((one) => isAt(air, one))
/** What a tap makes of it. */
export const nextAir = (air: Blow) => { const all = choicesOf(air); return all[(chosenIn(all, air) + 1) % all.length] }
const setAir = ({ name }: Air, { what, value }: Choice) => actOn(name, what, value, AIR_FAILS)
/** A tile or a row steps through the strengths. Without any it opens the page. */
export const airSteps = (air: Air) => (choicesOf(air).length > 1 ? setAir(air, nextAir(air)) : opens('Air'))
export const airBars = (air: Air) => { const all = air.speeds.length ? strengthsOf(air) : named(STRENGTHS, Object.keys(STRENGTHS)); return html`<span class="bars">${all.map((_, i) => html`<i class="${i <= chosenIn(all, air) && 'full'}" style="height: ${92 - 52 * (all.length - 1 - i) / Math.max(all.length - 1, 1)}px"></i>`)}</span>` }

const dial = ({ current, target }: Zone) => {
  const [least, most] = [WARM.least, WARM.most]
  const turn = (warmth: number) => (Math.min(most, Math.max(least, warmth)) - least) / (most - least) * 270 - 225
  const spot = (warmth: number, far: number) => { const angle = turn(warmth) * Math.PI / 180; return [420 + far * Math.cos(angle), 420 + far * Math.sin(angle)].map((one) => one.toFixed(1)) }
  const arc = (from: number, to: number) => html`M${spot(from, 360).join(' ')}A360 360 0 ${turn(to) - turn(from) > 180 ? 1 : 0} 1 ${spot(to, 360).join(' ')}`
  const [x, y] = target === null ? [] : spot(target, 360)
  const ring = `M${spot(least, 382).join(' ')}A382 382 0 1 1 ${spot(most, 382).join(' ')}A22 22 0 0 1 ${spot(most, 338).join(' ')}A338 338 0 1 0 ${spot(least, 338).join(' ')}A22 22 0 0 1 ${spot(least, 382).join(' ')}Z`
  const [nowX, nowY] = current === null ? [] : spot(current, 300)
  return html`<div class="dial">${rest(ring)}<svg width="840" height="780" role="img" aria-label="Heating">
    ${target !== null && html`<path d="${arc(least, target)}" fill="none" stroke="#000" stroke-width="44" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="44" fill="#fff" stroke="#000" stroke-width="7"/>`}
    ${current !== null && html`<circle cx="${nowX}" cy="${nowY}" r="11"/>`}
    <text class="aim" x="420" y="450">${target === null ? 'Off' : degreesOf(target)}</text>${current !== null && html`<text class="now" x="420" y="540">Now ${current}°</text>`}</svg></div>`
}

type State = { airUntil: { end: number, before: string | number, minutes: number } | null, speaker: string | null, isEnding: boolean }
export const climate = (app: App<State>): View<State, Says['climate']> => {
  const zoneNamed = (name: string) => app.home.zones.find((one) => one.name === name)
  /** The one that someone chose, else what plays music. */
  const speaker = () => { const { speakers } = app.home; const music = speakers.filter(({ isTv }) => !isTv); return speakers.find((one) => one.name === app.my.speaker) ?? music.find((one) => one.isPlaying) ?? music.find((one) => one.isOn) ?? speakers[0] ?? null }
  const airText = ({ mode, isOn, speed }: Air) => (mode ? AIR[mode] : !isOn ? 'Off' : speed ? percent(speed) : 'On')
  const airTabs = (air: Air) => { const all = choicesOf(air); return all.length > 0 && tabs(all, all[chosenIn(all, air)], (one) => setAir(air, one), ({ text }) => text) }
  const now = ({ current }: Zone) => (current === null ? '' : `Now ${current}°`)
  /** At what it is this second: the page can be a minute behind. */
  const airNow = (air: Air): Air => { const thing = app.newest(air.name); return thing?.kind === 'fan' ? { ...air, mode: thing.mode ?? null, speed: thing.speed ?? null } : air }
  const isHigh = (air: Blow | null = app.home.air) => { const strongest = app.home.air && strengthsOf(app.home.air).at(-1); return air !== null && strongest != null && isAt(air, strongest) }
  /** Someone may have chosen something else just now. */
  const minutesLeft = () => app.my.airUntil && isHigh() && Math.max(1, Math.ceil((app.my.airUntil.end - Date.now()) / 60_000))
  const leftText = () => minutesLeft() && `${minutesLeft()} min more`
  return {
    state: { airUntil: app.kept?.('air', ({ end, before, minutes }) => [end, minutes].every(Number.isFinite) && (Number.isFinite(before) || before in AIR)) ?? null, speaker: null, isEnding: false },
    apps: () => [(app.home.zones.length > 0 || app.home.air) && ['Climate', 'thermometer'] as const, app.home.speakers.length > 0 && ['Music', 'music'] as const].filter((one) => !!one),
    /** For the dock, the tiles and Controls. */
    says: () => ({ zone: app.home.zones.find(({ room }) => /^living/i.test(room ?? '')) ?? app.home.zones[0] ?? null, speaker: speaker(), air: app.home.air && airText(app.home.air) }),
    does: {
      chooseSpeaker: (name) => app.set({ speaker: name }),
      /** High for some minutes, then what it was. It is kept, so that a page that starts again still ends it. */
      airFor: async (minutes) => {
        const air = airNow(app.home.air!)
        const { name, mode, modes, speed, speeds } = air
        const usual = speeds.length && !modes.includes('auto') ? speeds[0] : 'auto'
        const before = app.my.airUntil?.before ?? (isHigh(air) ? usual : mode ?? (speeds.length && speed ? speed : usual))
        const airUntil = { end: Date.now() + Number(minutes) * 60_000, before, minutes: Number(minutes) }
        app.set({ airUntil })
        try {
          await app.keep('air', airUntil)
          const { what, value } = strengthsOf(air).at(-1)!
          return await app.act(name, what, value)
        } catch (error) {
          void app.keep('air', null)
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
      if (!isOver && (isHigh() || airUntil.end - Date.now() > airUntil.minutes * 60_000 - 20_000)) return
      const forget = () => { void app.keep('air', null); app.set({ airUntil: null }) }
      if (!isOver || !isHigh() || !isHigh(airNow(air))) return forget()
      if (app.my.isEnding) return
      app.set({ isEnding: true })
      app.act(air.name, Number.isFinite(airUntil.before) ? 'speed' : 'mode', airUntil.before).then(forget, () => {}).finally(() => setTimeout(() => app.set({ isEnding: false }), AGAIN))
    },
    pages: {
      Climate: {
        isThere: () => app.home.zones.length > 0 || app.home.air !== null,
        draw: () => {
          const { zones, air } = app.home
          const zone = (one: Zone) => html`<li><button class="zone" ${opens(`Heat:${one.name}`)}><span><b>${one.label}</b><small>${old(one.oldSince) || (one.isThere ? now(one) : 'Does not answer')}</small></span><strong>${one.target === null ? 'Off' : degreesOf(one.target)}</strong>${icon('chevron-right', 64)}</button>
            ${one.modes.length > 0 && tabs(Object.keys(HEATING).filter((mode) => one.modes.some((each) => each === mode)), one.mode, (mode) => actOn(one.name, 'mode', mode, HEAT_FAILS), (mode) => HEATING[mode])}</li>`
          return html`<ul class="zones" data-scroll="zones">${zones.map(zone)}
            ${air && html`<li><button class="zone" ${opens('Air')}><span><b>Ventilation</b><small>${old(air.oldSince) || (air.isThere ? leftText() : 'Does not answer')}</small></span>${icon('chevron-right', 64)}</button>${airTabs(air)}</li>`}</ul>`
        },
      },
      Heat: {
        title: (name) => `Heating, ${zoneNamed(name)?.label}`,
        isThere: (name) => zoneNamed(name) !== undefined,
        draw: (name) => {
          const zone = zoneNamed(name)
          if (!zone) return null
          const others = app.home.zones.filter((one) => one !== zone)
          const modes = Object.keys(HEATING).filter((mode) => zone.modes.some((each) => each === mode))
          return html`${dial(zone)}${zone.canSet && html`<div class="steps">${round('minus', 'Colder', actOn(name, 'set', warmer(zone, -1), HEAT_FAILS))}${round('plus', 'Warmer', actOn(name, 'set', warmer(zone, 1), HEAT_FAILS))}</div>`}
            <div class="about" data-scroll="${name}">${old(zone.oldSince)}${modes.map((mode) => option(HEATING[mode], '', zone.mode === mode, actOn(name, 'mode', mode, HEAT_FAILS)))}
              ${others.length > 0 && html`<h2>Other rooms</h2>${others.map((one) => html`<button class="other" ${opens(`Heat:${one.name}`)}><span>${one.label}</span><span>${one.current === null ? '' : `${one.current}°`}${icon('chevron-right')}</span></button>`)}`}</div>`
        },
      },
      Air: {
        title: () => 'Ventilation', isThere: () => app.home.air !== null,
        draw: () => {
          const { air } = app.home
          if (!air) return null
          const { modes, isThere, oldSince } = air
          const strengths = strengthsOf(air)
          const at = chosenIn(strengths, air)
          return html`<div class="strengths">${strengths.map((one, i) => html`<button class="${i <= at && 'full'}" ${setAir(air, one)} aria-pressed="${String(i === at)}">${one.text}</button>`).toReversed()}</div>
            <div class="about"><h1>${airText(air)}</h1><p>${old(oldSince) || (!isThere ? 'Does not answer' : leftText())}</p>
              ${named({ auto: AIR.auto, away: AIR.away }, modes).map((one) => option(one.text, '', isAt(air, one), setAir(air, one)))}
              ${strengths.length > 0 && html`<h2>High for a while</h2><div class="pills">${MINUTES.map((minutes) => pill(`${minutes} min`, on('airFor', minutes, AIR_FAILS), { isDark: Boolean(minutesLeft()) && app.my.airUntil?.minutes === minutes }))}</div>`}</div>`
        },
      },
      Music: {
        isThere: () => app.home.speakers.length > 0,
        opened: (name) => { if (name) app.set({ speaker: name }) },
        draw: () => {
          const { speakers } = app.home
          const shown = speaker()
          if (!shown) return null
          const { name, isPlaying, isOn, text, title, volume, can, oldSince } = shown
          const button = (what: string, words: string, sign: string, isDark = false) => can[what] && pill(words, actOn(name, what, true, `${shown.label} did not change`), { sign, isDark })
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
