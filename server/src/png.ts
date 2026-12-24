import { crc32, deflateSync } from 'node:zlib'
import type { Picture } from './areas.ts'
import type { Size } from './panels/panel.ts'

const chunk = (type: string, data: Buffer) => {
  const [size, sum, body] = [Buffer.alloc(4), Buffer.alloc(4), Buffer.concat([Buffer.from(type), data])]
  size.writeUInt32BE(data.length)
  sum.writeUInt32BE(crc32(body))
  return Buffer.concat([size, body, sum])
}

/** A page as a PNG in shades of grey. Its rows are the same as ours, each with a 0 in front for "no filter". */
export const png = ({ width, height }: Size, picture: Picture, bits = 1) => {
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, bits, 0, 0, 0, 0])
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  const rows = Array.from({ length: height }, (_, y) => [Buffer.of(0), picture.subarray(y * width * bits / 8, (y + 1) * width * bits / 8)])
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows.flat()))), chunk('IEND', Buffer.alloc(0))])
}
