import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

export const file = (events: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events.trim().split('\n').map((line) => line.trim()).join('\r\n')}\r\nEND:VCALENDAR\r\n`
export const event = (lines: string) => `BEGIN:VEVENT\n${lines.trim()}\nEND:VEVENT\n`

/** Calendars at secret addresses. `heard` has the address and the etag of every request. */
export const pretendCalendars = async () => {
  const party = (title: string) => file(event(`UID:1\nSUMMARY:${title}\nDTSTART:20261226T180000Z\nDTEND:20261226T200000Z`))
  const heard: [string, string | undefined][] = []
  const state = { noor: party('Party'), isAway: false }
  const server = createServer(({ url, headers }, response) => {
    heard.push([url!, headers['if-none-match']])
    const etag = `"${state.noor.length}"`
    if (url === '/hidden-noor?export' && !state.isAway) return headers['if-none-match'] === etag ? response.writeHead(304).end() : response.writeHead(200, { etag }).end(state.noor)
    if (url === '/hidden-sam') return response.writeHead(302, { location: '/hidden-sam-2' }).end()
    if (url === '/hidden-sam-2') return response.end(party('Football'))
    if (url === '/hidden-away') return response.writeHead(302, { location: 'http://127.0.0.2:1/hidden' }).end()
    if (url === '/hidden-round') return response.writeHead(302, { location: url }).end()
    if (url === '/hidden-large') return response.end(Buffer.alloc(21_000_000, ' '))
    return response.writeHead(state.isAway ? 500 : 404).end()
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, heard, state, party, stop: () => server.close() }
}
