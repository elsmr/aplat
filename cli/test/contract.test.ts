import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Aplat, Home, Kind, Thing } from '../../kit/aplat.d.ts'
import { openDemo } from '../../kit/demo/demo.js'
import { readPackage } from '../../server/src/dashboards/dashboard.ts'
import type { View } from '../../server/src/things/allowed.ts'

type Sent = View['things'][string]
/** Only for the compiler: what the server sends is what the contract says, and nothing is missing in it. */
type Unsaid = { [K in Kind]: Exclude<keyof Extract<Sent, { kind: K }>, keyof Thing<K> | 'members' | 'others'> }[Kind]
export const isRight: [Sent] extends [Thing] ? [Unsaid] extends [never] ? true : Unsaid : 'not what the server sends' = true

type Both = { home: Home, aplat: Aplat }
/** What there is, without what it is: the compiler says when this and the type are not the same. */
type Names<T> = { [K in keyof T]: T[K] extends (...given: any[]) => unknown ? 'function' : T[K] extends object ? Names<T[K]> : 'value' }
const CONTRACT: Names<Both> = {
  home: {
    version: 'value', listen: 'function', act: 'function', ask: 'function', picture: 'function', fresh: 'function',
    battery: { listen: 'function' }, air: { listen: 'function' }, messages: { listen: 'function', seen: 'function', open: 'function' },
  },
  aplat: {
    screen: { name: 'value', width: 'value', height: 'value', dpi: 'value', shades: 'value', touch: 'value', isLive: 'value' },
    follow: 'function', call: 'function', status: { listen: 'function' }, clean: 'function', pages: 'function', kept: 'function', keep: 'function', ring: 'function', history: 'function',
  },
}
const namesOf = (value: unknown): unknown => (typeof value === 'function' ? 'function' : typeof value !== 'object' || value === null ? 'value'
  : Object.fromEntries(Object.entries(value).map(([name, one]) => [name, namesOf(one)])))

const screen = { name: 'Hall', width: 800, height: 480, dpi: 124, shades: 2, touch: false, isLive: false }
const dashboard = readPackage(JSON.stringify({ aplat: { title: 'Try', connections: { norish: { actions: ['list_groceries'] } }, things: { lamp: { kind: 'light', can: ['dim'] } } } }))

/** The preload as Electron runs it, before a server that refuses nothing. */
const onScreen = () => {
  const given: Record<string, unknown> = {}
  const electron = {
    contextBridge: { exposeInMainWorld: (name: string, value: unknown) => { given[name] = value } },
    ipcRenderer: { on: () => {}, send: () => {}, invoke: async () => ({}) },
  }
  const run = new Function('require', 'process', readFileSync(new URL('../../server/src/preload.cjs', import.meta.url), 'utf8'))
  run(() => electron, { argv: [`--aplat=${encodeURIComponent(JSON.stringify(screen))}`] })
  return given as Both
}
const SIDES: Readonly<Record<string, () => Both>> = { 'on a screen': onScreen, 'in Demo': () => openDemo({ dashboard, screen } as Parameters<typeof openDemo>[0]) as unknown as Both }

for (const [side, open] of Object.entries(SIDES)) {
  test(`a page gets the same names ${side}`, () => {
    const { home, aplat } = open()
    assert.deepEqual(namesOf({ home, aplat }), CONTRACT)
    assert.deepEqual(aplat.screen, screen)
  })
  test(`what makes no sense is refused ${side}`, async () => {
    const { home, aplat } = open()
    await assert.rejects(home.act('lamp', { toString: () => 'dim' } as never, 40), Error)
    await assert.rejects(aplat.keep('all', 'x'.repeat(30_000)), Error)
    await assert.rejects(aplat.ring(['soon'] as never), Error)
    await aplat.keep('small', [1, 2])
    assert.equal(typeof aplat.follow('norish', 'list_groceries', {}, () => {}), 'function')
    assert.equal(typeof home.listen(() => {}), 'function')
  })
}
