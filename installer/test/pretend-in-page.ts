/** The port of `pretend.ts` in a page, for `bun run dev` and an address with `?pretend`. The dev server runs the emulator. */
type Answer = { id: number, bytes?: number[], error?: string }

export const pretendPort = (): SerialPort => {
  const hot = import.meta.hot!
  const waiting = new Map<number, (answer: Answer) => void>()
  let next = 0
  let toPage: ReadableStreamDefaultController<Uint8Array> | null = null
  hot.on('pretend:answer', (answer: Answer) => waiting.get(answer.id)?.(answer))
  hot.on('pretend:bytes', (bytes: number[]) => toPage?.enqueue(Uint8Array.from(bytes)))
  const ask = (what: string, given?: unknown) => new Promise<void>((resolve, reject) => {
    const id = next++
    waiting.set(id, ({ error }) => {
      waiting.delete(id)
      if (error) reject(new DOMException(error, 'NetworkError'))
      else resolve()
    })
    hot.send('pretend:ask', { id, what, given })
  })
  const port = {
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null as WritableStream<Uint8Array> | null,
    getInfo: () => ({ usbVendorId: 0x1a86, usbProductId: 0x7522 }),
    open: async () => {
      await ask('open')
      port.readable = new ReadableStream({ start: (controller) => { toPage = controller } })
      port.writable = new WritableStream({ write: (bytes) => ask('write', [...bytes]) })
    },
    close: async () => {
      port.readable = port.writable = toPage = null
      await ask('close')
    },
    setSignals: (lines: SerialOutputSignals) => ask('setSignals', lines),
  }
  return port as unknown as SerialPort
}
