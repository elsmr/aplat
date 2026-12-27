import type { Device } from '../../../devices/devices.ts'

export { devices as panels } from '../../../devices/devices.ts'
export type { Device as Panel, Size } from '../../../devices/devices.ts'

export const pixels = ({ dpi }: Device, millimetres: number) => Math.round(millimetres * dpi / 25.4)
