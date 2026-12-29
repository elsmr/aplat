import type { Answers } from './api.ts'
import type { Line } from './lately.ts'

type Moment = Date | string | null
export type Facts = {
  now: Date, startedAt: Date
  /** Null for one that somebody built. */
  aplat: string | null
  isContainer: boolean, memory: number
  screens: readonly {
    model: string, panel: { width: number, height: number, shades: number }, isOnline: boolean, lastSeen: Moment, firmware: string | null
    battery: { power: string, percent: number | null } | null, wifi: number | null, troubles: Readonly<Record<string, string>>
  }[]
  dashboards: readonly { problem: string | null }[]
  connections: readonly { kind: string, state: string }[]
  lines: readonly Line[]
}

const [MINUTE, HOUR, DAY] = [60, 3600, 86_400]
/** How long before: the time of day says when people are at home. */
const ago = (now: Date, moment: Moment) => {
  if (moment === null) return 'never'
  const seconds = Math.max(0, (now.getTime() - new Date(moment).getTime()) / 1000)
  const [size, unit] = seconds < 2 * MINUTE ? [1, 's'] : seconds < 2 * HOUR ? [MINUTE, 'min'] : seconds < 2 * DAY ? [HOUR, 'h'] : [DAY, 'days']
  return `${Math.round(seconds / Number(size))} ${unit} ago`
}
const part = (title: string, rows: readonly string[]) => (rows.length ? [title, ...rows.map((row) => `- ${row}`)] : [`${title}: none`])
/** "offline" is what a person reads for "away". */
const wordOf = (state: string) => (state === 'away' ? 'offline' : state)

/** What somebody who helps has to know. `about` names nothing of the home, because it always goes along. The `log` is as it was, and goes only when the person wants that. */
export const reportOf = ({ now, startedAt, aplat, isContainer, memory, screens, dashboards, connections, lines }: Facts): Answers['GET report'] => ({
  about: [
    `Aplat ${aplat ?? 'that they built'}${isContainer ? ' in Docker' : ''}, started ${ago(now, startedAt)}, ${Math.round(memory / 1_000_000)} MB`,
    `${process.platform} ${process.arch}, Electron ${process.versions.electron ?? 'none'}, Node ${process.versions.node}`,
    ...part('Screens', screens.map(({ model, panel, isOnline, lastSeen, firmware, battery, wifi, troubles }) => [
      `${model} ${panel.width}x${panel.height}, ${panel.shades} greys`, isOnline ? 'connected' : `offline, last seen ${ago(now, lastSeen)}`, ...(firmware ? [`firmware ${firmware}`] : []),
      ...(battery && battery.power !== 'none' ? [`${battery.power} ${battery.percent ?? '?'}%`] : []), ...(wifi === null ? [] : [`Wi-Fi ${wifi} dBm`]), ...(Object.keys(troubles).length ? ['a dashboard does not work'] : []),
    ].join(', '))),
    `Dashboards: ${dashboards.length}${dashboards.some(({ problem }) => problem) ? `, ${dashboards.filter(({ problem }) => problem).length} cannot be shown` : ''}`,
    ...part('Connections', connections.map(({ kind, state }) => `${kind}: ${wordOf(state)}`)),
  ].join('\n'),
  log: lines.map(({ at, who, text }) => `${new Date(at).toLocaleTimeString('en-GB')} ${who}: ${text}`).join('\n'),
})
