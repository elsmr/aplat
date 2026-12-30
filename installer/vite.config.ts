import { mkdirSync, writeFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, runnerImport } from 'vite'
import type { Plugin } from 'vite'
import { licenses, mode } from '../design/vite.ts'
import { seeedFlash } from './test/flash.ts'
import { pretendPort } from './test/pretend.ts'
import { pretendScreen } from './test/screen.ts'

const FLASH = 'out/pretend.bin'

/** It takes about as long as a real one. */
const PATIENCE = 1_500

/**
 * A new screen from Seeed for each start of the dev server, see `test/pretend.ts`. Without `QEMU` it is one that has Aplat
 * already, but no Wi-Fi: only the conversation over the cable works then.
 */
const pretend = (): Plugin => ({
  name: 'pretend',
  apply: 'serve',
  configureServer({ ws, httpServer }) {
    mkdirSync('out', { recursive: true })
    const flash = new Uint8Array(16 << 20).fill(0xff)
    flash.set(seeedFlash())
    writeFileSync(FLASH, flash)
    const { port, unplug } = pretendPort(FLASH, { cutAfter: Number(process.env.CUT_AFTER ?? Infinity), ...(!process.env.QEMU && { program: pretendScreen(FLASH, null, PATIENCE) }) })
    httpServer?.on('close', unplug)
    const does: Record<string, (given: never) => Promise<unknown>> = {
      open: async () => {
        await port.open({ baudRate: 115_200 })
        void port.readable!.pipeTo(new WritableStream({ write: (bytes) => ws.send('pretend:bytes', [...bytes]) })).catch(() => {})
      },
      close: () => port.close(),
      setSignals: (lines) => port.setSignals(lines),
      write: async (bytes: number[]) => {
        const writer = port.writable!.getWriter()
        await writer.write(Uint8Array.from(bytes)).finally(() => writer.releaseLock())
      },
    }
    ws.on('pretend:ask', async ({ id, what, given }, client) => {
      const error = await does[what](given as never).then(() => undefined, (failure: Error) => failure.message)
      client.send('pretend:answer', { id, error })
    })
  },
})

/** The first words are in the file itself, and React goes on from there. */
const prerender = (): Plugin => ({
  name: 'prerender',
  apply: 'build',
  transformIndexHtml: {
    order: 'pre',
    handler: async (page) => {
      const { module } = await runnerImport<{ html: string }>(new URL('src/page/prerender.tsx', import.meta.url).pathname)
      return page.replace('<!--page-->', () => module.html)
    },
  },
})

export default defineConfig({ /** One public copy is in a folder, and that in Aplat is not. */ base: './', plugins: [react(), tailwindcss(), prerender(), mode(), licenses('licenses.txt', ['fonts/OFL.txt', 'node_modules/tailwindcss/LICENSE', 'node_modules/tw-animate-css/LICENSE']), pretend()], build: { target: 'esnext', /** The policy of the page takes files, and no data in an address. */ assetsInlineLimit: 0 } })
