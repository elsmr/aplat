import { readFileSync } from 'node:fs'
import { png } from '../png.ts'
import type { Message } from './messages.ts'

/** There is nothing on this page that can run, and it loads only its own picture. */
export const POLICY = "default-src 'none'; img-src 'self' data:; font-src data:; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"

/** In the page itself, so that the first picture of the page already has its letters. */
const font = `@font-face { font-family: Inter; src: url(data:font/woff2;base64,${readFileSync(new URL('inter-latin-wght-normal.woff2', import.meta.url), 'base64')}); font-weight: 100 900 }`

/** The order in which dots become white as a place gets lighter, never as dark as black or as light as white. */
const DOTS = png({ width: 8, height: 8 }, Buffer.from(Array.from({ length: 64 }, (_, i) => {
  const [x, y] = [i % 8, i >> 3]
  const order = [0, 1, 2].reduce((sum, bit) => sum + (((x ^ y) >> bit & 1) * 2 + (y >> bit & 1)) * 4 ** (2 - bit), 0)
  return (order + 0.5) * 4
})), 8).toString('base64')
/** Half photo and half dots is lighter than half white exactly where the photo is lighter than its dot. Our threshold for black and white does the rest. */
const DOTTED = `figure::after { content: ''; position: absolute; inset: 0; opacity: .5; background: url(data:image/png;base64,${DOTS}) }`

/** `--u` is a pixel of the reTerminal E1003, smaller on a smaller screen. */
const LOOK = `
  * { margin: 0; box-sizing: border-box }
  html { --u: calc(100vmin / 1404) }
  body { height: 100vh; display: flex; flex-direction: column; overflow: hidden; overflow-wrap: anywhere; background: #fff; color: #000; font: 450 max(20px, calc(48 * var(--u)))/1.32 Inter, system-ui, sans-serif; letter-spacing: -.012em }
  figure { flex: 1 1 0; min-height: 0; position: relative }
  img { display: block; width: 100%; height: 100%; object-fit: contain; filter: grayscale(1) }
  form { flex: none; min-height: calc(360 * var(--u)); padding: calc(40 * var(--u)) calc(112 * var(--u)); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: calc(40 * var(--u)) }
  form div { flex: 1 1 calc(760 * var(--u)) }
  h1 { font-size: calc(108 * var(--u)); font-weight: 600; line-height: 1.08; letter-spacing: -.04em }
  p { margin-top: calc(12 * var(--u)) }
  nav { display: flex; max-width: 100%; gap: calc(28 * var(--u)) }
  button { height: calc(176 * var(--u)); min-width: calc(400 * var(--u)); padding: 0 calc(64 * var(--u)); border: max(2px, calc(4 * var(--u))) solid #000; border-radius: calc(88 * var(--u)); background: #fff; color: #000; font: 600 calc(64 * var(--u)) Inter, system-ui, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  nav button:first-child { background: #000; color: #fff }
  button:active { background: #000; color: #fff } nav button:first-child:active { background: #fff; color: #000 }
  .close { position: absolute; z-index: 1; top: calc(56 * var(--u)); right: calc(56 * var(--u)); height: calc(144 * var(--u)); min-width: 0; width: calc(144 * var(--u)); padding: 0; display: grid; place-items: center }
  svg { width: 50%; stroke: currentColor; stroke-width: 2.5; stroke-linecap: round }
  form:only-child { flex: 1; flex-flow: column; align-items: flex-start; justify-content: center; gap: calc(88 * var(--u)) }
  form:only-child div { flex: none } form:only-child h1 { font-size: calc(152 * var(--u)) }`

/** In the place of a picture that did not come. */
export const NO_PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1872 1044"><text x="936" y="540" font-family="Inter, system-ui, sans-serif" font-size="48" text-anchor="middle">There is no picture.</text></svg>'

const escape = (text: string) => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`)
const clock = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** For a screen that has nothing on it yet. */
export const HELLO_PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Hello</title><style>${font}
  body { margin: 0; height: 100vh; display: grid; place-content: center; background: #fff; color: #000; font: 650 17vmin Inter, sans-serif; letter-spacing: -.03em }</style><body>Hello`

/** A message over the whole screen. With buttons of its own there is also a cross, to close it without any of them. */
export const coverPage = ({ id, title, text, at, picture, buttons }: Message, shades: number) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Message</title>
<style>${font}${LOOK}${shades === 2 ? DOTTED : ''}</style><body>
${picture === null ? '' : `<figure><img decoding="sync" src="/${id}/picture" alt=""></figure>`}
<form method="post" action="/${id}/seen"><div><h1>${escape(title)}</h1><p>${[clock(at), escape(text)].filter(Boolean).join(' · ')}</p></div>
<nav>${buttons.map((one, i) => `<button name="button" value="${i}">${escape(one.title)}</button>`).join('') || '<button>Seen</button>'}</nav>
${buttons.length ? '<button class="close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M4 4 20 20M20 4 4 20"/></svg></button>' : ''}</form>`
