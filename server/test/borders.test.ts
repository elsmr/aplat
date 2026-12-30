import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

const ROOT = resolve(import.meta.dirname, '../..')
const filesIn = (folder: string) => readdirSync(`${ROOT}/${folder}`, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts') && !/(^|\/)(test|node_modules|dist)\/|\.test\.ts$/.test(name)).map((name) => `${folder}/${name}`)

test('all JSON from outside goes through a schema, see packages/aplat-core', () => {
  const lines = ['server/src', 'cli', 'packages', 'release'].flatMap(filesIn).filter((file) => file !== 'packages/aplat-core/contract.ts').flatMap((file) => readFileSync(`${ROOT}/${file}`, 'utf8').split('\n').map((line, i) => ({ at: `${file}:${i + 1}`, line })))
  assert.ok(lines.length > 10_000)
  const isComment = (line: string) => /^\s*(\/\/|\/?\*)/.test(line)
  const wrong = lines.filter(({ line }) => !isComment(line) && (/\bJSON\.parse\(|\{[^}]*\bjson\b[^}]*\} from 'node:stream\/consumers'/.test(line) || (/\.json\(\)/.test(line) && !/\bread\w*\(/.test(line))))
  assert.deepEqual(wrong.map(({ at, line }) => `${at} ${line.trim()}`), [], 'Read it with readJson, readOr or read')
})
