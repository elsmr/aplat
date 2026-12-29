/** What other apps would answer. In the form of their documentation, see the table in `kit/examples/README.md` for how sure that is. */
import { openMeteo, prices } from './energy.js'
import { own } from './own.js'

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000]
const at = (now, day, hours, minutes = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hours, minutes)
const textOf = (moment) => moment.toLocaleString('sv').slice(0, 16).replace(' ', 'T')
const dayOf = (moment) => moment.toLocaleDateString('sv')
const poster = (drawing) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" fill="#fff"><path fill="#000" d="M0 0h400v600H0z"/>${drawing}</svg>`)}`
const POSTERS = [
  '<circle cx="270" cy="150" r="62"/><path d="M0 600V440l110-170 70 100 60-80 160 200v110z"/><path fill="#000" d="m110 270 34 50-22-8-14 22-24-22z"/>',
  '<path d="m170 560 16-320h48l16 320zM178 220h64v-44l-32-34-32 34zM250 180l150-60v110l-150-32zM170 180 0 130v90l170-24z"/><path fill="#000" d="M180 320h60l3 50h-66zM174 430h72l3 50h-78z"/><path d="M0 560h400v12H0z"/>',
  '<path d="M60 380h280l-60 90H120zM200 130l110 220H200zM184 190v160H100z"/><path d="M0 500q50-24 100 0t100 0 100 0 100 0v14q-50 24-100 0t-100 0-100 0-100 0zM0 545q50-24 100 0t100 0 100 0 100 0v14q-50 24-100 0t-100 0-100 0-100 0z"/>',
]

const FILMS = [['The Long Winter', 'series', 'S02E04', 52, 10], ['Harbour Lights', 'series', 'S05E02', 47, 21], ['Paper Boats', 'movie', null, 103, 50]]
const downloads = (now) => FILMS.map(([title, kind, episodeKey, runtimeMin, hours], i) => {
  const [imdbId, since] = [`tt000000${i + 1}`, new Date(now - hours * HOUR).toISOString()]
  return { id: 31 - i, imdbId, episodeKey, state: i ? 'done' : 'imported', createdAt: since, updatedAt: since, item: { imdbId, kind, title, year: now.getFullYear(), runtimeMin, poster: `/images/posters/${imdbId}` } }
})

const PHOTOS = { reine: [7, 'Reine', '21:10'], aurora: [10, null, '11:32'] }
const photo = (id, now) => { const [years, , clock] = PHOTOS[id]; const taken = `${now.getFullYear() - years}${dayOf(now).slice(4)}T${clock}`; return { id, type: 'IMAGE', originalFileName: `${id}.jpg`, localDateTime: taken, fileCreatedAt: taken } }
const immich = ({ path = '' }, now) => {
  const [, id, more] = path.match(/^\/assets\/(\w+)(\/thumbnail)?$/) ?? []
  if (path === '/memories') return Object.keys(PHOTOS).map((id, i) => ({ id: `m${i}`, type: 'on_this_day', data: { year: now.getFullYear() - PHOTOS[id][0] }, memoryAt: photo(id, now).localDateTime.slice(0, 10), assets: [photo(id, now)] }))
  if (!own(PHOTOS, id)) return undefined
  return more ? `/kit/photos/${id}.jpg` : { ...photo(id, now), exifInfo: { city: PHOTOS[id][1], state: 'Nordland', country: 'Norway', dateTimeOriginal: photo(id, now).localDateTime } }
}

const LINES = [['12', 'Station'], ['M4', 'Harbour'], ['12', 'Station'], ['12', 'Station'], ['M4', 'Harbour'], ['12', 'Station']]
const departures = (now) => LINES.map(([name, direction], i) => {
  const when = textOf(new Date(Math.floor(now / MINUTE) * MINUTE + (4 + i * 9) * MINUTE))
  return { tripId: `1|${i}`, direction, line: { type: 'line', name, product: 'bus' }, when, plannedWhen: when, delay: 0, platform: null }
})

const MEETINGS = [['Standup', 9.5, 9.75], ['Design review', 11, 11.75, 'One look for all forms'], ['Lunch with Mei', 12.5, 13.5], ['Planning', 15, 16]]
const meetings = (now) => MEETINGS.map(([summary, start, end, title], i) => ({
  id: `meeting-${i}`, status: 'confirmed', summary, start: { dateTime: textOf(at(now, 0, 0, start * 60)) }, end: { dateTime: textOf(at(now, 0, 0, end * 60)) }, eventType: 'DEFAULT', ...(title && { attachments: [{ title, fileUrl: 'https://docs.example.com/forms' }] }),
}))
const REVIEWS = [[412, 'Faster first paint', 'ada', 2], [418, 'Drop the old menu', 'jonas', 1], [421, 'Keyboard for the date picker', 'mei', 0.1], [423, 'Fix the empty invoice', 'ada', 0.05]]
const ISSUES = [['APP-88', 'Retry a failed upload', 0], ['APP-92', 'Empty state for search', 1], ['APP-71', 'Shorter sign-up', 2]]

/** By app and action, each with the input and the moment. Undefined for what is not known. */
export const APPS = {
  'open-meteo': { request: openMeteo }, awattar: { request: prices }, bvg: { request: (_, now) => ({ departures: departures(now) }) }, immich: { request: immich },
  skoop: { list_downloads: (_, now) => ({ rows: downloads(now), total: FILMS.length }), get_picture: ({ address, path = address }) => poster(POSTERS[String(path).at(-1) - 1] ?? POSTERS[0]) },
  'google-calendar': { list_events: (_, now) => ({ summary: 'Work', timeZone: 'Europe/Berlin', events: meetings(now) }) },
  github: { search_pull_requests: (_, now) => ({ total_count: REVIEWS.length, incomplete_results: false, items: REVIEWS.map(([number, title, login, days]) => ({ number, title, user: { login }, created_at: textOf(new Date(now - days * DAY)), html_url: `https://github.com/example/app/pull/${number}` })) }) },
  linear: { list_issues: (_, now) => ({ issues: ISSUES.map(([id, title, days]) => ({ id, title, dueDate: dayOf(at(now, days, 12)), status: 'In Progress', assignee: 'You' })), hasNextPage: false }) },
}
/** What people call them. */
export const NAMES = { ha: 'Home Assistant', norish: 'Norish', calendar: 'Calendar', 'open-meteo': 'Open-Meteo', awattar: 'aWATTar', bvg: 'BVG', immich: 'Immich', skoop: 'Skoop', 'google-calendar': 'Google Calendar', github: 'GitHub', linear: 'Linear' }
