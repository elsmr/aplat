import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { json } from 'node:stream/consumers'
import { readLogin } from './login.ts'

const REMOVED = 4001
const WRONG = 4002
/** Most that a page can send at once, as on a screen. */
const MOST = 100_000

/**
 * Between a page here and the home it sees: each page has one connection to Aplat, and what the two say goes on as it is. What Aplat
 * says comes to the page as events, and what the page says as requests. The key stays in this program.
 */
export const openLive = (about: () => Promise<string>) => {
  const open = new Map<string, { socket: WebSocket, response: ServerResponse }>()

  const begin = async (response: ServerResponse) => {
    const login = readLogin()
    const tell = (told: object) => { response.write(`data: ${JSON.stringify(told)}\n\n`) }
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    const end = (problem: string, isOver: boolean) => {
      tell({ ended: problem, isOver })
      response.end()
    }
    if (!login) return end('This computer is not connected to an Aplat. Type: aplat login', true)
    const text = await about()
    const id = randomUUID()
    // Node takes headers here, which a browser does not.
    const socket = new WebSocket(`${login.address.replace(/^http/, 'ws')}/computer`, { headers: { authorization: `Bearer ${login.key}` } } as never)
    let isOpen = false
    open.set(id, { socket, response })
    response.on('close', () => {
      open.delete(id)
      socket.close()
    })
    socket.onopen = () => {
      isOpen = true
      socket.send(text)
      tell({ id })
    }
    socket.onmessage = ({ data }) => { response.write(`data: ${data}\n\n`) }
    socket.onclose = ({ code, reason }) => {
      if (!open.delete(id)) return
      if (!isOpen) return end(`Your Aplat at ${login.address} does not let this computer in, or is not there. If it is there, type: aplat login`, false)
      end([REMOVED, WRONG].includes(code) ? reason : `Your Aplat at ${login.address} went away.`, code === REMOVED || code === WRONG)
    }
  }

  return {
    answer: async (request: IncomingMessage, response: ServerResponse) => {
      if (request.method === 'GET') return begin(response)
      const one = open.get(new URL(request.url!, 'http://aplat').searchParams.get('id') ?? '')
      if (request.method !== 'POST' || !one || !(Number(request.headers['content-length']) <= MOST)) return void response.writeHead(404).end()
      one.socket.send(JSON.stringify(await json(request)))
      response.writeHead(204).end()
    },
    close: () => { for (const { socket } of open.values()) socket.close() },
  }
}
