/** The browser itself draws the page into a canvas, where the emulator can read its pixels. Chrome and Edge can since 157. */

const MOST_FOR_PROBE = 1500

/** Draws `element`, a child of `canvas`, each time that it looks different. */
const drawInto = (canvas, element, { width, height }, drawn) => {
  const ink = canvas.getContext('2d')
  canvas.setAttribute('content', 'drawable')
  element.setAttribute('drawable', '')
  Object.assign(canvas, { width, height })
  canvas.append(element)
  canvas.onpaint = () => {
    ink.fillStyle = '#fff'
    ink.fillRect(0, 0, width, height)
    const where = ink.drawElementImage(element, 0, 0, width, height)
    // Only Chromium before 157 says it, and wants to hear it again, or a press does not get there.
    if (where) canvas.updateElementGeometry(element, { transform: where })
    drawn(ink)
  }
}

/** Null when this browser cannot do it. Chromium 156 draws a canvas in the page at the wrong place, and then it `isShifted`. */
export const canDraw = async () => {
  if (!('drawElementImage' in CanvasRenderingContext2D.prototype)) return null
  const [canvas, box, inner] = ['canvas', 'div', 'canvas'].map((name) => document.createElement(name))
  const size = { width: 32, height: 32 }
  canvas.style = 'position: fixed; left: 0; top: 0; width: 32px; height: 32px; pointer-events: none'
  box.style = 'width: 32px; height: 32px; padding: 16px; box-sizing: border-box; background: #fff'
  Object.assign(inner, { width: 16, height: 16 }).getContext('2d').fillRect(0, 0, 16, 16)
  box.append(inner)
  const found = new Promise((resolve) => {
    setTimeout(resolve, MOST_FOR_PROBE, null)
    try {
      drawInto(canvas, box, size, (ink) => {
        const isShifted = ink.getImageData(24, 24, 1, 1).data[0] > 127
        // Later, because Chromium crashes when the canvas goes away while it paints.
        setTimeout(resolve, 0, { isShifted })
      })
    } catch { resolve(null) }
  })
  document.body.append(canvas)
  return found.finally(() => canvas.remove())
}

/** Puts the frame with the page under the glass, where presses go through to it. `drawn` gets the pixels. */
export const drawPage = (glass, frame, { width, height }, drawn) => {
  const canvas = document.createElement('canvas')
  // With one dot of the screen for each pixel, the page is laid out as on the screen.
  const zoom = 1 / devicePixelRatio
  frame.style = `border: 0; display: block; width: ${width}px; height: ${height}px; zoom: ${zoom}`
  // As large as the frame, and only then made to fit: else a press ends at another place of the page.
  canvas.style = `position: absolute; left: ${glass.style.left}; top: ${glass.style.top}; width: ${width * zoom}px; height: ${height * zoom}px; transform-origin: 0 0; transform: scale(${glass.getBoundingClientRect().width / width / zoom})`
  glass.style.pointerEvents = 'none'
  glass.before(canvas)
  drawInto(canvas, frame, { width, height }, (ink) => drawn(ink.getImageData(0, 0, width, height)))
}
