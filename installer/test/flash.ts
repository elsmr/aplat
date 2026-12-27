/** The flash of a screen as Seeed sells it, as far as the installer looks at it. The layout is that of a real one. */
import type { Wifi } from '../src/parts.ts'

const text = (value: string) => new TextEncoder().encode(value)
const empty = (bytes: number) => new Uint8Array(bytes).fill(0xff)

type Row = { space: number, type: number, key: string, value: Uint8Array }

/** One page for each Wi-Fi, the last one is the newest. The oldest comes last in the flash, as after a while in use. */
export const nvsWith = (known: readonly Wifi[]) => {
  const flash = empty(0x7d000)
  known.forEach(({ name, password }, age) => {
    const page = flash.subarray((known.length - 1 - age) * 4096, (known.length - age) * 4096)
    const view = new DataView(page.buffer, page.byteOffset, page.byteLength)
    view.setUint32(0, 0xfffffffe, true)
    view.setUint32(4, age, true)
    const ssid = new Uint8Array(36)
    ssid[0] = text(name).length
    ssid.set(text(name), 4)
    const pswd = new Uint8Array(65)
    pswd.set(text(password))
    const rows: Row[] = [
      { space: 0, type: 0x01, key: 'phy', value: Uint8Array.of(1) }, { space: 0, type: 0x01, key: 'nvs.net80211', value: Uint8Array.of(2) },
      { space: 1, type: 0x42, key: 'sta.ssid', value: text('of something else') }, { space: 2, type: 0x42, key: 'sta.ssid', value: ssid }, { space: 2, type: 0x42, key: 'sta.pswd', value: pswd },
    ]
    rows.reduce((row, { space, type, key, value }) => {
      const at = 64 + row * 32
      const isBlob = type === 0x42
      const span = isBlob ? 1 + Math.ceil(value.length / 32) : 1
      page.set([space, type, span, isBlob ? 0 : 0xff], at)
      page.set(Uint8Array.from({ ...text(key), length: 16 }), at + 8)
      if (isBlob) view.setUint16(at + 24, value.length, true)
      page.set(value, isBlob ? at + 32 : at + 24)
      for (let i = row; i < row + span; i++) page[32 + (i >> 2)] &= ~(1 << (i % 4 * 2))
      return row + span
    }, 0)
  })
  return flash
}

export const seeedFlash = (nvs = nvsWith([{ name: 'Kastanje', password: 'under the tree' }])) => {
  const flash = empty(0xa0000)
  const view = new DataView(flash.buffer)
  const parts = [['nvs', 1, 2, 0x9000, 0x7d000], ['otadata', 1, 0, 0x86000, 0x2000], ['phy_init', 1, 1, 0x88000, 0x1000], ['app0', 0, 16, 0x90000, 0xc00000], ['app1', 0, 17, 0xc90000, 0xc00000]] as const
  parts.forEach(([name, type, kind, address, bytes], i) => {
    const at = 0x8000 + i * 32
    flash.set([0xaa, 0x50, type, kind], at)
    view.setUint32(at + 4, address, true)
    view.setUint32(at + 8, bytes, true)
    flash.set(Uint8Array.from({ ...text(name), length: 20 }), at + 12)
  })
  flash.set(nvs, 0x9000)
  flash.set(text('.pio/libdeps/reterminal_e1003/ESP32Ping/ping.cpp'), 0x972bf)
  return flash
}
