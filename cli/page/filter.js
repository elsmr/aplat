/** @import { Emulated } from '@elsmr/eink-devices' */
import { forGlass } from '/aplat/emulator/follow.js'
import { look, newGlass } from '/aplat/emulator/glass.js'

/** How bright a pixel is, with the weights of the server. */
const LIGHT = '.2148 .7148 .0703 0 0 '.repeat(3)
/** For the greys of a photo, which are a little green: how light each of those of `GREYS` is, and what it becomes. */
const PHOTO = [[100, 1], [130, 2], [160, 1], [256, 2]]

/** Red, green and blue of each shade on this glass, 0 to 1. */
const coloursOf = (device, light) => {
  const { shades } = device
  const seen = look({ ...newGlass({ ...device, width: shades, height: 1 }), shades: Uint8Array.from({ length: shades }, (_, shade) => shade) }, 0, undefined, light)
  return Array.from({ length: shades }, (_, shade) => Array.from(seen.subarray(shade * 4, shade * 4 + 3), (part) => part / 255))
}
/** One place for each byte of light, so that nothing is rounded in another way than on the server. */
const table = (colourAt) => ['R', 'G', 'B'].map((name, part) => `<feFunc${name} type="discrete" tableValues="${Array.from({ length: 256 }, (_, byte) => colourAt(byte)[part].toFixed(4)).join(' ')}"/>`).join('')
const greysFor = (colours) => `
  <feColorMatrix in="SourceGraphic" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 -1 0 0"/>
  <feComponentTransfer result="photo"><feFuncA type="discrete" tableValues="${Array.from({ length: 256 }, (_, byte) => Number(byte > 28 && byte < 42)).join(' ')}"/></feComponentTransfer>
  <feColorMatrix in="SourceGraphic" values="${LIGHT} 0 0 0 1 0"/>
  <feComponentTransfer>${table((byte) => colours[PHOTO.find(([below]) => byte < below)[1]])}</feComponentTransfer>
  <feComposite in2="photo" operator="in" result="greys"/>
  <feMerge><feMergeNode in="dots"/><feMergeNode in="greys"/></feMerge>`

/**
 * For a browser that cannot read what it draws: the page in the shades of the device, at once and without traces.
 * Puts the frame over the glass. With `isPlain` it is only black, white and the greys between, as a picture of the server.
 */
export const filterPage = (glass, frame, /** @type {Emulated} */ device, { light, isPlain = false }) => {
  const { width, height, shades } = device
  const colours = coloursOf(forGlass(device), light)
  const shadeOf = (byte) => Math.round(byte * (shades - 1) / 255)
  const colourOf = (shade) => (isPlain ? Array(3).fill(shade / (shades - 1)) : colours[Math.round(shade * (colours.length - 1) / (shades - 1))])
  const holder = document.createElement('div')
  holder.innerHTML = `<svg width="0" height="0" style="position: absolute"><filter id="ink" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feColorMatrix values="${LIGHT} 0 0 0 1 0"/><feComponentTransfer result="dots">${table((byte) => colourOf(shadeOf(byte)))}</feComponentTransfer>
    ${device.glass.greys && !isPlain ? greysFor(colours) : ''}</filter></svg>`
  holder.append(frame)
  const place = () => {
    const box = glass.getBoundingClientRect()
    // A page has to find one dot of the screen for each pixel. Where `zoom` does not reach into a frame, `scale` only makes it smaller.
    const isZoomed = (frame.style.zoom = String(1 / devicePixelRatio), frame.contentWindow?.innerWidth === width)
    const own = isZoomed ? 1 / devicePixelRatio : 1
    if (!isZoomed) frame.style.zoom = ''
    const whole = Math.round(box.width / width * devicePixelRatio)
    const scale = Math.abs(box.width / width * devicePixelRatio - whole) < 0.01 ? whole / devicePixelRatio / own : box.width / width / own
    // Between two pixels the dots of a photo would get a pattern.
    const around = glass.parentElement.getBoundingClientRect()
    const [x, y] = ['left', 'top'].map((side) => Math.round(box[side] * devicePixelRatio) / devicePixelRatio - around[side])
    // On a layer of its own it is made smaller after the filter, so thin lines stay.
    holder.style = `position: absolute; left: ${x}px; top: ${y}px; transform-origin: 0 0; transform: scale(${scale}); will-change: transform`
  }
  frame.style = `border: 0; display: block; width: ${width}px; height: ${height}px; filter: url(#ink)`
  glass.style.visibility = 'hidden'
  glass.after(holder)
  frame.addEventListener('load', place)
  addEventListener('resize', place)
}
