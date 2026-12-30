/**
 * The licences of what others made in the program `screen`, as one text to give along with it.
 *
 * `node licenses.ts > <file>` is what `run` calls. Cargo says which crates are in the program. What is offered under the Apache License
 * is taken under it, because that asks for one text and not for one of each.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

type Crate = { name: string, version: string, license: string | null, authors: string[], source: string | null, manifest_path: string }

const FOR = ['--features', 'screen']
const TARGET = 'xtensa-esp32s3-none-elf'
const cargo = (...given: string[]) => execFileSync('cargo', [...given, ...FOR], { cwd: import.meta.dirname, encoding: 'utf8', maxBuffer: 1 << 28 })
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').trim()

const linked = new Set(cargo('tree', '--edges', 'normal,no-proc-macro', '--target', TARGET, '--prefix', 'none', '--format', '{p}').split('\n').map((line) => line.split(' ').slice(0, 2).join(' ')))
const { packages }: { packages: Crate[] } = JSON.parse(cargo('metadata', '--format-version', '1', '--filter-platform', TARGET))
const crates = packages.filter(({ name, version, source }) => source && linked.has(`${name} v${version}`))

const MIT = read('../LICENSE').split('\n\n').slice(2).join('\n\n')
const isApache = ({ license }: Crate) => /(^|OR |\/)Apache-2\.0($| OR|\/)/.test(license ?? '')
const textsOf = ({ name, license, authors, manifest_path }: Crate, wanted: RegExp) => {
  const folder = dirname(manifest_path)
  const texts = readdirSync(folder).filter((file) => wanted.test(file)).map((file) => readFileSync(join(folder, file), 'utf8').trim())
  if (texts.length || wanted === NOTICE || license === '0BSD') return texts
  if (license === 'MIT') return [`Copyright (c) ${authors.join(', ')}\n\n${MIT}`]
  throw new Error(`${name} is under "${license}" and brings no text of it. Look at it, and say here what to do.`)
}
const NOTICE = /^notice/i
const titleOf = ({ name, version, license }: Crate) => `${name} ${version} (${license})`
const part = (title: string, ...texts: string[]) => [`=== ${title} ===`, ...texts].join('\n\n')

console.log([
  part('Aplat', read('../LICENSE')),
  part('Inter, the letters of what the screen says by itself', read('../packages/aplat-kit/fonts/inter.LICENSE')),
  part('Lucide, the signs of what the screen says by itself', read('../packages/aplat-kit/icons.LICENSE')),
  part('The Wi-Fi of Espressif', read('wifi.LICENSE')),
  ...crates.filter((one) => !isApache(one)).map((one) => part(titleOf(one), ...textsOf(one, /^(licen[cs]e|copying|notice|unlicense)/i))),
  part('Under the Apache License 2.0', [
    'The bootloader and the Wi-Fi: ESP-IDF, Copyright (c) Espressif Systems (Shanghai) CO LTD, https://github.com/espressif/esp-idf',
    'The standard library of Rust: Copyright (c) The Rust Project Contributors, https://github.com/rust-lang/rust',
    ...crates.filter(isApache).flatMap((one) => [`${titleOf(one)}${one.authors.length ? `, ${one.authors.join(', ')}` : ''}`, ...textsOf(one, NOTICE)]),
  ].join('\n'), read('../LICENSES/Apache-2.0.txt')),
].join('\n\n'))
