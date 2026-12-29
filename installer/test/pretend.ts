/**
 * A port with a screen on it that is not there: Espressif's emulator runs the real start program of the chip, the real
 * helper of esptool-js and our real firmware, and the two reset lines work as on the board.
 *
 * It has no Wi-Fi and no display, takes any speed, and holds only 16 MB, so the size that it tells is changed on the way.
 *
 * Or `protocol/examples/pretend_screen.rs` runs instead: no chip, but the commands of our firmware and a home with networks.
 */
import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'

const QEMU = process.env.QEMU ?? 'qemu-system-xtensa'
/** The answer to the question for the size of the flash: 0x18 is 16 MB, 0x19 is 32 MB. */
const SIZE_ANSWER = Buffer.from([0x9d, 0x60, 0x18, 0x00])
const [FROM_USB, FROM_FLASH] = ['0x07', '0x08']

type Options = {
  /** Does what the cable does wrong: `cutAfter` bytes have gone to the screen, it is pulled out. */
  cutAfter?: number
  /** A hole in what comes from the screen after every so many bytes, as when the computer is busy. Only in long answers. */
  losesEvery?: number
  /** After so many bytes from the screen it says nothing more, until it is started again. */
  hangsAfter?: number
  /** Nothing is heard of the first start after the installation. */
  missesStart?: boolean
  isTaken?: boolean
  isSmall?: boolean
  /** Added to the log after the start, because there is no Wi-Fi here. */
  says?: string
  /** What runs instead of the emulator, from the start. */
  program?: readonly [command: string, ...given: string[]]
  /** Damages what the program says, or what it hears. */
  damages?: { fromScreen?: (text: string) => string, toScreen?: (text: string) => string }
}

export const pretendPort = (flash: string, { cutAfter = Infinity, losesEvery = Infinity, hangsAfter = Infinity, missesStart = false, isTaken = false, isSmall = false, says = 'INFO - connected\n', program, damages = {} }: Options = {}) => {
  let chip: ChildProcessWithoutNullStreams | null = null
  let toPage: ReadableStreamDefaultController<Uint8Array> | null = null
  let sent = 0
  let heard = 0
  let holes = 0
  let isHanging = false
  let starts = 0
  let lines = { dataTerminalReady: false, requestToSend: false }

  const stop = () => {
    chip?.kill('SIGKILL')
    chip = null
  }
  const change = (bytes: Uint8Array, how?: (text: string) => string) => (how ? Buffer.from(how(Buffer.from(bytes).toString('latin1')), 'latin1') : bytes)
  const tell = (bytes: Uint8Array) => {
    const isHole = bytes.length > 200 && heard > (holes + 1) * losesEvery
    heard += bytes.length
    if (isHole) {
      holes++
      return tell(Buffer.concat([bytes.subarray(0, 126), bytes.subarray(153)]))
    }
    if (!isHanging && hangsAfter < heard) {
      isHanging = true
      hangsAfter = Infinity
    }
    if (bytes.length && !isHanging) try { toPage?.enqueue(new Uint8Array(bytes)) } catch { /* the page closed it */ }
  }
  const run = (from: string) => {
    stop()
    const [command, ...given] = program ?? [QEMU, '-display', 'none', '-monitor', 'none', '-serial', 'stdio', '-machine', 'esp32s3', '-m', '8M', '-drive', `file=${flash},if=mtd,format=raw`, '-global', `driver=esp32s3.gpio,property=strap_mode,value=${from}`]
    const mine = spawn(command, given)
    chip = mine
    isHanging = missesStart && from === FROM_FLASH && !starts++
    mine.stdin.on('error', () => {})
    let held = Buffer.alloc(0)
    let log = ''
    let hasStarted = false
    mine.stdout.on('data', (more: Buffer) => {
      if (mine !== chip) return
      if (program) return tell(change(more, damages.fromScreen))
      const all = Buffer.concat([held, more])
      const at = isSmall ? -1 : all.indexOf(SIZE_ANSWER)
      if (at >= 0) all[at + 2] = 0x19
      const begun = [3, 2, 1].find((length) => all.subarray(-length).equals(SIZE_ANSWER.subarray(0, length))) ?? 0
      held = all.subarray(all.length - begun)
      tell(all.subarray(0, all.length - begun))
      if (from !== FROM_FLASH || hasStarted) return
      log += more.toString('latin1')
      hasStarted = /BOOT .*\n/.test(log)
      if (hasStarted) tell(Buffer.from(says))
    })
  }
  const pullOut = () => {
    stop()
    toPage?.error(new DOMException('The device has been lost.', 'NetworkError'))
    toPage = null
  }

  const port = {
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null as WritableStream<Uint8Array> | null,
    getInfo: () => ({ usbVendorId: 0x1a86, usbProductId: 0x7522 }),
    open: async () => {
      if (isTaken) throw new DOMException("Failed to execute 'open' on 'SerialPort': Failed to open serial port.", 'NetworkError')
      port.readable = new ReadableStream({ start: (controller) => { toPage = controller } })
      port.writable = new WritableStream({
        write: async (bytes) => {
          sent += bytes.length
          if (sent > cutAfter) {
            pullOut()
            throw new DOMException('The device has been lost.', 'NetworkError')
          }
          await new Promise((resolve) => chip ? chip.stdin.write(change(bytes, damages.toScreen), resolve) : resolve(null))
        },
      })
    },
    close: async () => {
      port.readable = port.writable = null
      toPage = null
    },
    /** Two transistors: RTS alone holds the chip, DTR alone holds the pin that it looks at when it starts. */
    setSignals: async (change: Partial<typeof lines>) => {
      const isHeld = ({ dataTerminalReady, requestToSend }: typeof lines) => requestToSend && !dataTerminalReady
      const next = { ...lines, ...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)) }
      if (isHeld(next)) stop()
      else if (isHeld(lines)) run(next.dataTerminalReady ? FROM_USB : FROM_FLASH)
      lines = next
    },
  }
  if (program) run(FROM_FLASH)
  return { port: port as unknown as SerialPort, sent: () => sent, holes: () => holes, unplug: pullOut }
}
