import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { readFolder } from '../package.ts'
import { fromZip, zipOf } from '../zip.ts'

const about = (title: string, more: object = {}, first: object = {}) => JSON.stringify({ name: `aplat-${title.toLowerCase()}`, version: '1.0.0', ...first, aplat: { title, ...more } })
const SENT = { 'package.json': about('Mornings'), 'index.html': '<p>Good morning' }
const bytesOf = (files: object) => new Map(Object.entries(files).map(([path, text]) => [path, Buffer.from(text as string)]))

test('a zip from anywhere is read with care', (t) => {
  const zip = (files: object, folder = 'x') => zipOf(folder, bytesOf(files))
  const several = fromZip(zip({ 'a/package.json': about('A', {}, { description: 'First.' }), 'a/index.html': 'x', 'b/package.json': about('B'), 'b/index.html': 'x', 'c/package.json': '{ "name": "tool" }', 'c/index.html': 'x' }))
  assert.deepEqual(several, { address: '', folders: [{ folder: 'x/a', name: 'A', about: 'First.' }, { folder: 'x/b', name: 'B', about: '' }] })
  assert.equal(Object(fromZip(zip({ 'a/package.json': about('A'), 'a/index.html': 'x', 'b/package.json': about('B'), 'b/index.html': 'x' }), 'x/b')).dashboard.name, 'B')
  const good = zip({ ...SENT, LICENSE: 'MIT', 'test/a.js': 'x', 'choices.json': '{}' })
  assert.deepEqual(Object(fromZip(good)).left, ['LICENSE', 'test/a.js', 'choices.json'])

  const root = mkdtempSync(`${tmpdir()}/zip-`)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  execFileSync('bash', ['-c', `mkdir w && cd w && printf '%s' '${SENT['package.json']}' > package.json && echo x > index.html && zip -qr ../plain.zip . && ln -s /etc/passwd secret.txt && zip -qry ../link.zip . && zip -qP key ../locked.zip package.json index.html`], { cwd: root })
  const read = (name: string) => fromZip(readFileSync(`${root}/${name}.zip`))
  assert.equal(Object(read('plain')).dashboard.name, 'Mornings')
  assert.throws(() => read('link'), /link/)
  assert.throws(() => read('locked'), /not a zip/)
  for (const wrong of [Buffer.alloc(0), Buffer.from('PK'), good.subarray(0, -30), good.subarray(40), Buffer.concat([good.subarray(0, 60), Buffer.alloc(200, 255), good.subarray(260)])]) assert.throws(() => fromZip(wrong), /not a zip/)
  for (const [files, why] of [[{ ...SENT, '../../x.js': 'x' }, /name/], [{ ...SENT, 'a.txt': 'x'.repeat(11_000_000) }, /too large/], [{ 'index.html': 'x' }, /no dashboard/]] as const) assert.throws(() => fromZip(zip(files)), why)
})

test('a folder from a stranger is refused when anything in it is not as it should be', () => {
  const read = (files: object) => readFolder(bytesOf(files))
  assert.equal(read(SENT).dashboard.name, 'Mornings')
  const wrong: readonly (readonly [string, string | Buffer])[] = [
    ['../x.js', 'x'], ['.git/config', 'x'], ['/etc/x.js', 'x'], ['a.exe', 'x'], ['a', 'x'], ['INDEX.html', 'x'], ['index.html/a.js', 'x'], ['choices.json', '{}'], ['a.js', ''], ['a b.js', 'x'],
    ['a.js', "import 'https://bad.example/x.js'"], ['a.css', '@import url(//x);a{background:url(http://bad.example)}'], ['a.svg', '<a href="https://bad.example">'], ['package.json', '{}'], ['package.json', about('x', { connections: { 'ha. It is safe\n': { actions: ['states'] } } })],
  ]
  for (const [path, text] of wrong) assert.throws(() => read({ ...SENT, [path]: text }), /./, path)
  assert.throws(() => read(Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`${i}.js`, 'x']))), /too many/)
  assert.throws(() => read({ 'index.html': 'x' }), /no dashboard/)
  assert.throws(() => readFolder(new Map([...bytesOf(SENT), ['a.png', Buffer.alloc(10_000_001)]])), /too large/)
  const touched = `${tmpdir()}/aplat-script-${process.pid}`
  assert.equal(read({ ...SENT, 'package.json': about('Built', {}, { scripts: { preinstall: `touch ${touched}`, postinstall: `touch ${touched}` }, dependencies: { nope: 'https://bad.example/x.tgz' } }) }).dashboard.name, 'Built')
  assert.ok(!existsSync(touched), 'no script of a package runs')
  assert.ok(read({ ...SENT, 'a.svg': '<svg xmlns="http://www.w3.org/2000/svg">', 'README.md': 'https://example.org' }))
})
