import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { test } from 'node:test'
import { everyFile } from '../check.ts'

/** From before there were packages, by who does it. What was mended goes out, and nothing comes in. */
const STILL_WRONG: Readonly<Record<string, readonly string[]>> = {
  app: ['aplat-design', 'cli/folder.ts', 'cli/page/glass.js', 'design/vite.ts', 'server/src/commands.ts', 'server/src/screens/schedule.ts'],
  cli: ['e2e/news.ts', 'kit/aplat.d.ts', 'kit/demo/apps.js', 'kit/demo/demo.js', 'kit/demo/house.js', 'kit/demo/script.js', 'server/src/api.ts', 'server/src/commands.ts', 'server/src/contract.ts', 'server/src/dashboards/dashboard.ts', 'server/src/dashboards/store.ts', 'server/src/mcp/look.ts', 'server/src/mcp/measure.js', 'server/src/panels/panel.ts', 'server/src/screens/schedule.ts', 'server/src/share/package.ts', 'server/src/share/repository.ts', 'server/src/share/zip.ts', 'server/src/things/allowed.ts', 'server/test/temp.ts'],
  'dashboards/home': ['kit/demo/demo.js', 'kit/demo/food.js', 'kit/demo/script.js', 'server/src/connections/home-assistant/follow.ts', 'server/src/dashboards/dashboard.ts', 'server/src/dashboards/store.ts', 'server/src/server.ts', 'server/src/settings.ts', 'server/src/things/allowed.ts', 'server/src/things/kinds.ts', 'server/test/pretend-calendars.ts', 'server/test/pretend-home.ts', 'server/test/temp.ts'],
  design: ['kit/pictures/glance-trmnl.png', 'kit/pictures/month-reterminal-e1003.png', 'kit/pictures/week-kindle-paperwhite-3.png'],
  docs: ['server/test/pretend-git.ts', 'server/test/pretend-home.ts'],
  e2e: ['server/src/protocol.ts', 'server/src/share/zip.ts', 'server/test/port.ts', 'server/test/pretend-git.ts', 'server/test/pretend-home.ts', 'server/test/temp.ts'],
  firmware: ['server/src/voice/level.ts', 'server/src/voice/speech.ts'],
  installer: ['aplat-design', 'app/src/words.ts', 'design/vite.ts', 'server/test/temp.ts'],
  kit: ['server/src/dashboards/dashboard.ts', 'server/src/dashboards/store.ts', 'server/src/mcp/look.ts', 'server/src/mcp/measure.js', 'server/src/page.ts', 'server/src/panels/panel.ts', 'server/src/png.ts', 'server/src/screens/picture.ts'],
  release: ['installer/worker.ts', 'server/src/contract.ts', 'server/src/newest.ts', 'server/test/temp.ts'],
  server: ['firmware/sign.ts', 'installer/src/parts.ts', 'kit/demo/apps.js', 'kit/demo/demo.js', 'kit/demo/house.js', 'kit/demo/script.js', 'kit/icons.js', 'kit/picture.js', 'kit/scroll.cjs'],
}

const ROOT = join(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')
const files = everyFile().filter((file) => existsSync(join(ROOT, file)))

type About = { name?: string, dependencies?: Readonly<Record<string, string>>, devDependencies?: Readonly<Record<string, string>> }
const ABOUT: ReadonlyMap<string, About> = new Map(files.filter((file) => /(^|\/)package\.json$/.test(file)).map((file) => [dirname(file), JSON.parse(read(file))]))
const FOLDERS: ReadonlyMap<string | undefined, string> = new Map([...ABOUT].map(([folder, { name }]) => [name, folder]))
const isLibrary = (folder: string) => /^packages\/[^/]+$/.test(folder)
const packageOf = (path: string): string => { const folder = dirname(path); return ABOUT.has(folder) ? folder : packageOf(folder) }
const namedBy = (folder: string) => { const { dependencies, devDependencies } = ABOUT.get(folder)!; return Object.keys({ ...dependencies, ...devDependencies }) }

type Wanted = { wanted: string, isType?: boolean, isRead?: boolean }
/** What a file imports, and each path that it names, for what it reads. */
const wantedBy = (file: string): readonly Wanted[] => {
  const text = read(file)
  const imported = [...text.matchAll(/^(?:.*[ }])?(?:from|import|import\(|require\() ?(['"])([\w@./-]+)\1/gm)].map(([line, , wanted]) => ({ wanted, isType: /^(im|ex)port type /.test(line) }))
  const paths = [...text.matchAll(/['"`](\.\.\/[^'"`$\s]*)/g)].map(([, wanted]) => ({ wanted, isRead: true }))
  return [...imported, ...paths.filter(({ wanted }) => !imported.some((one) => one.wanted === wanted))]
}
/** The program that runs a file brings these, and a browser asks its server for the last. */
const isGiven = (wanted: string) => wanted.startsWith('node:') || wanted === 'electron' || wanted.startsWith('/')
const wrongIn = (file: string) => {
  const own = packageOf(file)
  return wantedBy(file).flatMap(({ wanted, isType, isRead }) => {
    if (isGiven(wanted)) return []
    if (wanted.startsWith('.')) {
      const path = normalize(join(dirname(file), wanted))
      if (!existsSync(join(ROOT, path)) || [path, join(path, 'x')].some((one) => packageOf(one) === own)) return []
      // A program may read what another made, like the app that the server gives to a browser. Into a library and out of it there is no such way.
      if (isRead && !isLibrary(own) && !path.startsWith('packages/')) return []
      return file.startsWith('app/') && isType && path === 'server/src/api.ts' ? [] : [path]
    }
    const name = wanted.match(/^(@[^/]+\/)?[^/]+/)![0]
    const folder = FOLDERS.get(name)
    return folder === own || (namedBy(own).includes(name) && (folder === undefined || isLibrary(folder))) ? [] : [name]
  }).map((what) => ({ who: own === '.' ? file.split('/')[0] : own, what }))
}

test('a package is used by its name, and only by who has it in its package.json. Programs do not use each other', () => {
  const code = files.filter((file) => /\.(tsx?|[cm]?js)$/.test(file) && !file.endsWith('.d.ts'))
  const wrong = Object.entries(Object.groupBy(code.flatMap(wrongIn), ({ who }) => who)).map(([who, all]) => [who, [...new Set(all!.map(({ what }) => what))].toSorted()] as const)
  assert.deepEqual(Object.fromEntries(wrong), STILL_WRONG, 'Mend it. What is no longer wrong goes out of the list, and nothing comes into it')
})

test('libraries want only libraries, in no circle, and those for e-ink know nothing of Aplat', () => {
  const reach = (folder: string, way: readonly string[] = []): readonly string[] => {
    assert.ok(!way.includes(folder), `A circle: ${[...way, folder].join(' -> ')}`)
    return namedBy(folder).flatMap((name) => FOLDERS.get(name) ?? []).flatMap((one) => [one, ...reach(one, [...way, folder])])
  }
  for (const folder of [...ABOUT.keys()].filter(isLibrary)) {
    const may = folder.startsWith('packages/eink-') ? 'packages/eink-' : 'packages/'
    assert.deepEqual(reach(folder).filter((one) => !one.startsWith(may)), [], folder)
  }
})

test('the use in the README of each library works', () => {
  for (const folder of [...ABOUT.keys()].filter(isLibrary)) {
    const [, use] = read(`${folder}/README.md`).match(/^```ts\n([^]*?)^```$/m) ?? []
    assert.ok(use, `${folder} has none`)
    execFileSync(process.execPath, ['--input-type=module-typescript', '--eval', use], { cwd: join(ROOT, folder), stdio: 'pipe' })
  }
})
