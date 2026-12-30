/** Turns a photo into what the ink can show. Without this every grey becomes the nearest shade, and a face a stain. */

/** Between how light a grey is and how light it looks. Lower gives a lighter picture. Chosen on a normal screen, never tried on the device. */
const GAMMA = 1.35
/** Of the darkest and the lightest pixels, how many may become plain black and white. */
const CLIPPED = 0.01
const NEIGHBOURS = [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]]
const MOST_KEPT = 24
/** How light the two greys are on the glass, 0 to 1. Judged by eye on the device, see docs/07. */
const [DARK, LIGHT] = [0.25, 0.75]
/**
 * Red, green and blue of a pixel of a photo that becomes grey on a screen that can. Each is on the side of the middle where
 * its `dot` is, so everywhere else it is that dot. No text or icon has these colours, they are a little green.
 */
export const GREYS = [
  { dot: 0, isLight: false, colour: [60, 100, 60] },
  { dot: 0, isLight: true, colour: [90, 120, 90] },
  { dot: 1, isLight: false, colour: [120, 150, 120] },
  { dot: 1, isLight: true, colour: [170, 200, 170] },
]

/** Greys from 0 to 1, stretched so that the picture has real black and real white. */
export const greysOf = ({ data }) => {
  const greys = Float32Array.from({ length: data.length / 4 }, (_, i) => (data[i * 4] * 0.2126 + data[i * 4 + 1] * 0.7152 + data[i * 4 + 2] * 0.0722) / 255)
  const sorted = greys.toSorted()
  const [low, high] = [sorted[Math.floor(sorted.length * CLIPPED)], sorted[Math.floor((sorted.length - 1) * (1 - CLIPPED))]]
  return high - low < 0.05 ? greys : greys.map((grey) => Math.min(1, Math.max(0, (grey - low) / (high - low))))
}

/** Every pixel becomes what `choose` says, and what that is off goes to its neighbours. */
const spread = (wantedOf, width, choose) => {
  const light = Float32Array.from(wantedOf)
  const height = light.length / width
  for (let y = 0; y < height; y++) {
    const way = y % 2 ? -1 : 1
    for (let i = 0; i < width; i++) {
      const x = way > 0 ? i : width - 1 - i
      const at = y * width + x
      const wanted = light[at]
      light[at] = choose(wanted, at)
      for (const [dx, dy, part] of NEIGHBOURS) {
        const [nx, ny] = [x + dx * way, y + dy]
        if (nx >= 0 && nx < width && ny < height) light[ny * width + nx] += (wanted - light[at]) * part
      }
    }
  }
  return light
}
const asSeen = (greys) => greys.map((grey) => grey ** GAMMA)
/** Every pixel becomes a shade. Gives values from 0 to 1. */
export const dither = (greys, width, shades) =>
  spread(shades === 2 ? asSeen(greys) : greys, width, (wanted) => Math.min(1, Math.max(0, Math.round(wanted * (shades - 1)) / (shades - 1))))

const nearest = (all, wanted) => all.reduce((best, one) => (Math.abs(one - wanted) < Math.abs(best - wanted) ? one : best))
/** The same photo in four greys, for a pixel that is a dot already: a black one never becomes white, and a white one never black. */
export const inGreys = (greys, width, dots) =>
  spread(asSeen(greys), width, (wanted, at) => nearest(dots[at] ? [DARK, LIGHT, 1] : [0, DARK, LIGHT], wanted))
/** Red, green and blue for every pixel. */
const coloursOf = (greys, width, shades) => {
  const dots = dither(greys, width, shades)
  const plain = (light) => Array(3).fill(Math.round(light * 255))
  if (shades !== 2) return Array.from(dots, plain)
  return Array.from(inGreys(greys, width, dots), (light, at) => GREYS.find(({ dot, isLight }) => dot === dots[at] && light === (isLight ? LIGHT : DARK))?.colour ?? plain(light))
}

const load = async (src) => {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}
/** The middle of the picture in this shape, as pixels, or all of it on white. */
const cut = (image, width, height, isWhole = false) => {
  const context = new OffscreenCanvas(width, height).getContext('2d')
  const scale = Math[isWhole ? 'min' : 'max'](width / image.width, height / image.height)
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, (width - image.width * scale) / 2, (height - image.height * scale) / 2, image.width * scale, image.height * scale)
  return context.getImageData(0, 0, width, height)
}

/** How well a photo does in ink, to choose the best of some: much black and white and little in between. From 0 to 1. */
export const strengthOf = async (src) => {
  const greys = greysOf(cut(await load(src), 64, 64))
  const mean = greys.reduce((sum, grey) => sum + grey, 0) / greys.length
  return 2 * Math.sqrt(greys.reduce((sum, grey) => sum + (grey - mean) ** 2, 0) / greys.length)
}

let made = new Map()
/** Fills a canvas with the picture in its `data-picture`, dot for dot. One that was made before is there at once. */
export const paint = async (canvas, shades) => {
  const { picture, whole } = canvas.dataset
  const [width, height] = [Math.round(canvas.clientWidth), Math.round(canvas.clientHeight)]
  if (!width || !height) return
  const key = `${width}x${height} ${whole} ${picture}`
  const put = () => {
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d').putImageData(made.get(key), 0, 0)
  }
  if (made.has(key)) return put()
  try {
    const pixels = cut(await load(picture), width, height, Boolean(whole))
    coloursOf(greysOf(pixels), width, shades).forEach((colour, i) => pixels.data.set(colour, i * 4))
    made = new Map([...[...made].slice(1 - MOST_KEPT), [key, pixels]])
    put()
  } catch {
    canvas.parentElement.classList.add('gone')
  }
}
