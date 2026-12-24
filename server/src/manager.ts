import { readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { readChanges } from './dashboards/dashboard.ts'
import type { Need } from './dashboards/dashboard.ts'
import { Outdated, oneAtATime } from './dashboards/store.ts'
import type { Store } from './dashboards/store.ts'
import type { OpenScreen } from './server.ts'
import { changeScreen, readSettings } from './settings.ts'
import type { connect } from './things/allowed.ts'

type Parts = {
  /** The settings, which also hold the keys. */
  file: string
  store: Store
  screens: readonly Pick<OpenScreen, 'id' | 'state' | 'become' | 'reload'>[]
  connected: (dashboard: string, needs: Readonly<Record<string, Need>>) => Pick<ReturnType<typeof connect>, 'needs'>
}

/** Whoever reads the file sees the old text or the new one, never a part. */
const replace = async (file: string, text: string) => {
  const real = await realpath(file)
  const { mode } = await stat(real)
  await rm(`${real}.new`, { force: true })
  await writeFile(`${real}.new`, text, { mode, flush: true })
  await rename(`${real}.new`, real)
}

const parse = (body: string): Record<string, unknown> => {
  try {
    return Object(JSON.parse(body))
  } catch {
    throw new Error('This is not valid JSON.')
  }
}

/** The commands under /api. */
export const openManager = ({ file, store, screens, connected }: Parts) => {
  const inTurn = oneAtATime()

  const change = (id: string, { name, dashboard }: Record<string, unknown>) => inTurn(async () => {
    if (name === undefined && dashboard === undefined) throw new Error('Give a "name", a "dashboard" or both.')
    if (name !== undefined && (typeof name !== 'string' || !name)) throw new Error('"name" must be a text.')
    if (dashboard !== undefined && dashboard !== null && typeof dashboard !== 'string') throw new Error('"dashboard" must be the name of a dashboard, or null for the url in the settings.')
    if (dashboard) await store.read(dashboard)
    const text = changeScreen(await readFile(file, 'utf8'), id, { name, dashboard })
    const settings = readSettings(text)
    const next = [...settings.screens, settings.pretend].find((one) => one?.id === id)
    const screen = screens.find((one) => one.id === id)
    if (!screen || !next) throw new Error(`The screen "${id}" is new in the settings. Restart the server first.`)
    await replace(file, text)
    screen.become(next)
    return screen.state()
  })

  /** Loads a dashboard again where it is shown, when there is something new. */
  const saved = async (id: string, base: unknown, saving: Promise<string>) => {
    const version = await saving
    if (version !== base) for (const screen of screens) if (screen.state().dashboard === id) screen.reload()
    return { version }
  }

  const list = async () => (await store.list()).map(({ id, version, dashboard, problem }) =>
    ({ id, name: dashboard?.name ?? id, version, needs: dashboard ? connected(id, dashboard.needs).needs : [], problem }))

  const carryOut = (method: string, path: string, body: string): unknown => {
    const [, what, id, more = ''] = path.match(/^\/api\/(screens|dashboards)(?:\/([a-z0-9-]+)(\/versions|\/back)?)?$/) ?? []
    const route = `${method} ${what}${id ? '/id' : ''}${more}`
    if (route === 'GET screens') return screens.map((screen) => screen.state())
    if (route === 'POST screens/id') return change(id, parse(body))
    if (route === 'GET dashboards') return list()
    if (route === 'GET dashboards/id/versions') return store.versions(id)
    const { version, files, to } = method === 'POST' ? parse(body) : {}
    if (route === 'POST dashboards/id') return saved(id, version, store.save(id, version, readChanges(files)))
    if (route === 'POST dashboards/id/back') return saved(id, version, store.goBack(id, version, to))
    return undefined
  }

  return async (method: string, path: string, body: string): Promise<{ code: number, body: unknown }> => {
    try {
      const answer = await carryOut(method, path, body)
      return answer === undefined ? { code: 404, body: { problem: 'There is no such command.' } } : { code: 200, body: answer }
    } catch (error) {
      return { code: error instanceof Outdated ? 409 : 400, body: { problem: (error as Error).message } }
    }
  }
}
