import { INK } from './ink.ts'

type Step = readonly [drawing: string, ms: number]
type Frame = { svg: string, ms: number }
const SHAKE = (name: string): readonly Step[] => [[name, 200], ['still', 200], [name, 250]]

/** What each cat does: it stays still for `rest` ms, then shows the steps `[drawing, ms]`. */
const MOVES: Readonly<Record<string, Readonly<Record<string, { rest: number, steps: readonly Step[] }>>>> = {
  'sleep': { breath: { rest: 18000, steps: [['in', 1400], ['still', 1400], ['in', 1400]] }, ear: { rest: 26000, steps: SHAKE('ear') } },
  'rest-2': { tail: { rest: 19000, steps: [['tail 1', 250], ['tail 2', 350], ['tail 1', 250]] }, ear: { rest: 27000, steps: SHAKE('ear') } },
  'stretch': { paw: { rest: 21000, steps: [['reach 1', 300], ['reach 2', 350], ['reach 1', 300]] } },
  'wash': { paw: { rest: 17000, steps: [['down', 350], ['still', 300], ['down', 350]] } },
  'sun': { kick: { rest: 23000, steps: [['kick 1', 300], ['kick 2', 350], ['kick 1', 300]] } },
  'rain-2': { rain: { rest: 16000, steps: [['fall 1', 250], ['fall 2', 250], ['fall 3', 250]] }, ear: { rest: 22000, steps: SHAKE('ear') } },
  'cold': { snow: { rest: 18000, steps: [['sink 1', 350], ['sink 2', 350], ['sink 3', 350]] } },
  'cook': { tail: { rest: 17000, steps: [['up', 300], ['still', 250], ['down', 300]] } },
  'leave': { walk: { rest: 300, steps: [['front', 280], ['still', 220], ['hind', 280], ['still', 220], ['front', 280]] } },
  'play': { ball: { rest: 20000, steps: [['lift', 300], ['tap', 220], ['roll', 350], ['tap', 300]] } },
  'party': { tail: { rest: 18000, steps: [['left', 300], ['still', 220], ['right', 300]] }, ball: { rest: 24000, steps: [['roll 1', 300], ['roll 2', 250]] } },
}
/** These cats move once, when they appear, and then stand still. */
const ONCE = ['leave']

export const poses = Object.keys(MOVES)
export const moves = (pose: string | null) => Object.keys(MOVES[known(pose)])
const known = (pose: string | null) => pose !== null && Object.hasOwn(MOVES, pose) ? pose : 'rest-2'
const kept = <T>(make: (key: string) => T) => { const found = new Map<string, T>(); return (key: string) => found.get(key) ?? found.set(key, make(key)).get(key)! }

const path = (rows: Readonly<Record<string, string>>) => Object.entries(rows).map(([y, row]) => row.replace(/(\d+) (\d+) ?/g, `M$1 ${y}.5h$2`)).join('')

const drawing = kept(key => {
  const [pose, name] = key.split('/')
  const { width, height, room: [top, right, left], drawings } = INK[pose]
  const [w, h] = [width + right - left, height - top]
  const layer = (ink: 'black' | 'white') => path({ ...drawings.still[ink], ...drawings[name][ink] })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges"><path d="${layer('white')}" stroke="#fff"/><path d="${layer('black')}" stroke="#000"/></svg>`
})
const step = (pose: string) => ([name, ms]: Step): Frame => ({ svg: drawing(`${pose}/${name}`), ms })

/** The steps of one round: `[{ svg, ms }]`. The first is the still drawing; a last step of `Infinity` stays. */
export const frames = kept(name => {
  const pose = known(name)
  const round = Object.values(MOVES[pose]).flatMap(({ rest, steps }): readonly Step[] => [['still', rest], ...steps])
  return [...round, ...ONCE.includes(pose) ? [['still', Infinity] as const] : []].map(step(pose))
})

/** The step to show after `time` ms, and how long it still stays. */
export const frameAt = (list: readonly Frame[], time: number) => {
  const total = list.reduce((sum, { ms }) => sum + ms, 0)
  const find = (now: number, [first, ...rest]: readonly Frame[]): { svg: string, left: number } => now < first.ms ? { svg: first.svg, left: first.ms - now } : find(now - first.ms, rest)
  return find(total === Infinity ? time : time % total, list)
}

if (globalThis.customElements && !customElements.get('house-cat')) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  /** When a cat that moves once appeared, and when it was last seen. A redraw is not a new appearance. */
  const seen = new Map<string, { since: number, last: number }>()
  const appeared = (pose: string, now: number) => {
    const { since, last } = seen.get(pose) ?? { since: now, last: -Infinity }
    const start = now - last > 1500 ? now : since
    seen.set(pose, { since: start, last: now })
    return start
  }

  customElements.define('house-cat', class extends HTMLElement {
    static observedAttributes = ['pose']
    #timer: ReturnType<typeof setTimeout> | undefined
    #shown: string | undefined
    #act: { list: readonly Frame[], start: number, end: number } | undefined

    connectedCallback() {
      this.ariaHidden = 'true'
      if (!this.shadowRoot) this.attachShadow({ mode: 'open' })
      calm.addEventListener('change', this.#show)
      this.#show()
    }

    disconnectedCallback() {
      clearTimeout(this.#timer)
      calm.removeEventListener('change', this.#show)
      const pose = known(this.getAttribute('pose'))
      if (seen.has(pose)) seen.set(pose, { ...seen.get(pose)!, last: performance.now() })
    }

    attributeChangedCallback() {
      this.#act = undefined
      if (this.isConnected && this.shadowRoot) this.#show()
    }

    /** Shows one movement now, and then goes back to the shared clock. */
    play(move: string) {
      const pose = known(this.getAttribute('pose'))
      this.#act = { start: performance.now(), list: [...MOVES[pose][move].steps, ['still', Infinity] as const].map(step(pose)), end: MOVES[pose][move].steps.reduce((sum, [, ms]) => sum + ms, 2000) }
      this.#show()
    }

    #now(pose: string) {
      const now = performance.now()
      if (this.#act && now - this.#act.start < this.#act.end) {
        const { svg, left } = frameAt(this.#act.list, now - this.#act.start)
        return { svg, left: Math.min(left, this.#act.end - now + this.#act.start) }
      }
      if (calm.matches || this.hasAttribute('still')) return { svg: frames(pose)[0].svg, left: Infinity }
      return frameAt(frames(pose), ONCE.includes(pose) ? now - appeared(pose, now) : now)
    }

    #show = () => {
      clearTimeout(this.#timer)
      const pose = known(this.getAttribute('pose'))
      const { svg, left } = this.#now(pose)
      if (svg !== this.#shown) {
        const { width, height, hang = 0, room: [top, , side] } = INK[pose]
        this.shadowRoot!.innerHTML = `<style>:host{display:inline-block;vertical-align:bottom;width:${width}px;height:${height - hang}px}svg{display:block;margin:${top}px 0 ${-hang}px ${side}px}</style>${svg}`
        this.#shown = svg
      }
      if (left < Infinity) this.#timer = setTimeout(this.#show, left + 1)
    }
  })
}
