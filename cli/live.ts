import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { text } from 'node:stream/consumers'
import * as v from 'valibot'
import { readJson } from '@elsmr/aplat-core'
import { readLogin } from './login.ts'

const REMOVED = 4001
const WRONG = 4002
/** Aplat says something every 20 seconds. */
const SILENT = 50_000
/** Most that a page can send at once, as on a screen. */
const MOST = 100_000

/**
 * Between a page here and the home it sees: each page has one connection to Aplat, and what the two say goes on as it is, one JSON on
 * each line. The key of this computer stays in this program.
 */
export const openLive = (about: () => Promise<string>) => {
  const open = new Map<string, WebSocket>()
  return {
    /** Goes on until one of the two goes away. */
    begin: async (response: ServerResponse) => {
      const [login, text] = [readLogin(), await about().catch(() => null)]
      const tell = (told: object) => { response.write(`${JSON.stringify(told)}\n`) }
      response.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
      const end = (problem: string, isOver: boolean) => {
        tell({ ended: problem, isOver })
        response.end()
      }
      if (!login) return end('This computer is not connected to an Aplat. Type: npx @elsmr/aplat login', true)
      if (text === null) return end('There is no package.json.', false)
      const id = randomUUID()
      // Node takes headers here, which a browser does not.
      const socket = new WebSocket(`${login.address.replace(/^http/, 'ws')}/computer`, { headers: { authorization: `Bearer ${login.key}` } } as never)
      let isOpen = false
      open.set(id, socket)
      response.on('close', () => {
        open.delete(id)
        socket.close()
      })
      let silent = setTimeout(() => socket.close(), SILENT)
      socket.onopen = () => {
        isOpen = true
        socket.send(text)
        tell({ id })
      }
      socket.onmessage = ({ data }) => {
        clearTimeout(silent)
        silent = setTimeout(() => socket.close(), SILENT)
        response.write(`${data}\n`)
      }
      socket.onclose = ({ code, reason }) => {
        clearTimeout(silent)
        if (!open.delete(id)) return
        if (!isOpen) return end(`Your Aplat at ${login.address} does not let this computer in, or is not there. If it is there, type: npx @elsmr/aplat login`, false)
        end([REMOVED, WRONG].includes(code) ? reason : `Your Aplat at ${login.address} went away.`, code === REMOVED || code === WRONG)
      }
    },
    /** What the page says. It hears whether that got there. */
    pass: async (request: IncomingMessage, response: ServerResponse) => {
      const socket = open.get(new URL(request.url!, 'http://aplat').searchParams.get('id') ?? '')
      if (!socket || !(Number(request.headers['content-length']) <= MOST)) return void response.writeHead(404).end()
      socket.send(JSON.stringify(readJson(v.unknown(), await text(request))))
      response.writeHead(204).end()
    },
    close: () => { for (const socket of open.values()) socket.close() },
  }
}
