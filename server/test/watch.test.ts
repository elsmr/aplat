import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import type { WebSocket } from 'ws'
import { watch } from '../src/watch.ts'

/** Stands for 15 seconds. */
const EVERY = 50
const newSocket = () => {
  const count = { pings: 0, ends: 0 }
  const events = new EventEmitter()
  const socket = Object.assign(events, { ping: () => { count.pings++ }, terminate: () => { count.ends++; events.emit('close') } })
  return { socket, count, watched: socket as unknown as WebSocket }
}

test('a screen that keeps talking still hears from us', async () => {
  const { socket, count, watched } = newSocket()
  watch(watched, EVERY)
  for (let i = 0; i < 60; i++) {
    await wait(EVERY / 5)
    socket.emit('message')
  }
  socket.emit('close')
  assert.ok(count.pings >= 8 && count.ends === 0, JSON.stringify(count))
})

test('a screen that says nothing is dropped, one that only answers is not', async () => {
  const [silent, alive] = [newSocket(), newSocket()]
  watch(silent.watched, EVERY)
  watch(alive.watched, EVERY)
  for (let i = 0; i < 10; i++) {
    await wait(EVERY)
    alive.socket.emit('pong')
  }
  alive.socket.emit('close')
  assert.deepEqual([silent.count.ends, alive.count.ends], [1, 0])
  assert.ok(silent.count.pings === 3 && alive.count.pings >= 7, JSON.stringify([silent.count, alive.count]))
})
