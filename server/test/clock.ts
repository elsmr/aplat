import { syncBuiltinESMExports } from 'node:module'
import { mock } from 'node:test'

const { setImmediate: soon, setTimeout: later } = globalThis
/** Milliseconds of the tests, for each one of the real clock. */
const AT_ONCE = 50

/**
 * Lets all timers in this file go fifty times as fast, those of the tests and those of what they test. Between two steps all that came over
 * the network is handled, and both ends of it are in this program. So on a busy computer this time goes slower too, and nothing is late by that.
 * One clock for the whole file: with one for each test, Node lets a timer that is left of one test take away another one in the next.
 */
export const hurry = () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  syncBuiltinESMExports()
  const step = () => {
    mock.timers.tick(AT_ONCE)
    later(() => soon(step), 1).unref()
  }
  step()
}
