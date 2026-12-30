import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/** Puts mode.js in the <head> of a page. As a file of its own it could come after the first paint. */
export const mode = (): Plugin => ({
  name: 'aplat-mode',
  transformIndexHtml: () => [{ tag: 'script', children: readFileSync(new URL('./mode.js', import.meta.url), 'utf8'), injectTo: 'head-prepend' }],
})

/** Writes the licences of what others made into `fileName` of the build. Vite only finds those of code, so `others` has the files, from here, of the styles, typefaces and pictures that a page uses. */
export const licenses = (fileName: string, others: readonly string[]): Plugin => ({
  name: 'aplat-licenses',
  config: () => ({ build: { license: { fileName } } }),
  generateBundle: { order: 'post', handler(_, { [fileName]: file }) {
    if (file?.type !== 'asset') throw new Error('Vite made no file with licences.')
    file.source = [file.source, ...others.map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'))].join('\n---\n\n')
  } },
})
