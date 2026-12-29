/**
 * Runs inside the page, so it can use nothing from outside of itself. Finds text that is smaller than `smallest` pixels, text that
 * is cut off, or lies on other text or under something, what does not fit, and files that are not there.
 */
export const measure = (smallest) => {
  const MOST = 6
  const short = (text) => text.replace(/\s+/g, ' ').trim().slice(0, 40)
  const parentOf = (element) => element.parentElement ?? element.getRootNode().host ?? null
  const rootsIn = (root) => [root, ...[...root.querySelectorAll('*')].flatMap(({ shadowRoot }) => (shadowRoot ? rootsIn(shadowRoot) : []))]
  const textsIn = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const texts = []
    while (walker.nextNode()) if (walker.currentNode.data.trim()) texts.push(walker.currentNode)
    return texts
  }
  /** How much larger it is drawn than its style says. */
  const scaleOf = (element) => {
    const drawing = element.getScreenCTM?.()
    if (drawing) return Math.hypot(drawing.c, drawing.d)
    const { width, height } = element.getBoundingClientRect()
    return element.offsetWidth && element.offsetHeight ? Math.sqrt(width * height / element.offsetWidth / element.offsetHeight) : 1
  }
  const isCutBy = ({ left, top, right, bottom }, box, size) =>
    left < box.left - 2 || right > box.right + 2 || top < box.top - size * 0.3 || bottom > box.bottom + size * 0.3
  /** Without the empty part above and below the letters. */
  const lettersIn = ({ left, top, right, bottom, height }) => ({ left: left + 1, top: top + height * 0.22, right: right - 1, bottom: bottom - height * 0.22 })
  const isOver = (a, b) => a.boxes.some((p) => b.boxes.some((q) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom))
  const page = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }

  const scrolls = [...document.querySelectorAll('body *')].filter((element) => {
    const { overflowX, overflowY } = getComputedStyle(element)
    const can = (how) => ['auto', 'scroll'].includes(how)
    return (can(overflowY) && element.scrollHeight > element.clientHeight + 1) || (can(overflowX) && element.scrollWidth > element.clientWidth + 1)
  })
  const seen = rootsIn(document.documentElement).flatMap(textsIn).flatMap((node) => {
    const element = node.parentElement ?? node.getRootNode().host
    if (!element || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || ['SCRIPT', 'STYLE', 'TITLE'].includes(element.tagName)) return []
    const range = document.createRange()
    range.selectNodeContents(node)
    const boxes = [...range.getClientRects()].filter(({ width, height }) => width > 1 && height > 1)
    if (!boxes.length) return []
    const size = parseFloat(getComputedStyle(element).fontSize) * scaleOf(element)
    const clips = []
    const scroller = scrolls.find((one) => one.contains(element))
    for (let one = element; one && one !== scroller && one !== document.body && one !== document.documentElement; one = parentOf(one)) {
      if (/hidden|clip/.test(getComputedStyle(one).overflow) && !one.ownerSVGElement) clips.push(one.getBoundingClientRect())
    }
    return [{ element, whole: node.data, boxes: boxes.map(lettersIn), text: short(node.data), size: Math.round(size * 10) / 10, isCut: [...(scroller ? [] : [page]), ...clips].some((box) => boxes.some((text) => isCutBy(text, box, size))), isFurther: !!scroller && boxes.some((text) => isCutBy(text, scroller.getBoundingClientRect(), size)) }]
  })
  const whole = seen.filter(({ isCut, isFurther }) => !isCut && !isFurther)
  /** The same words in the same place are one text in two parts, like a number that is white on black and black on white. */
  const isSame = (a, b) => a.whole === b.whole && ['left', 'top', 'right', 'bottom'].every((side) => Math.abs(a.boxes[0][side] - b.boxes[0][side]) < 1)
  /** Something that is not see-through lies on it. */
  const isUnder = ({ element, boxes }) => boxes.some(({ left, top, right, bottom }) => [left + 1, (left + right) / 2, right - 1].some((x) => {
    const above = document.elementFromPoint(x, (top + bottom) / 2)
    if (!above || above.contains(element) || element.contains(above) || element.getRootNode() !== document) return false
    return !/^rgba\(.*, 0\)$/.test(getComputedStyle(above).backgroundColor)
  }))
  const { scrollWidth, scrollHeight } = document.scrollingElement ?? document.documentElement
  const missing = performance.getEntriesByType('resource').filter(({ responseStatus }) => responseStatus >= 400)
  return {
    missing: missing.slice(0, MOST).map(({ name }) => decodeURIComponent(new URL(name).pathname.slice(1))),
    small: seen.filter(({ size }) => size < smallest).slice(0, MOST).map(({ text, size }) => ({ text, size })),
    cut: seen.filter(({ isCut }) => isCut).slice(0, MOST).map(({ text }) => text),
    over: whole.flatMap((a, i) => whole.slice(i + 1).filter((b) => isOver(a, b) && !isSame(a, b)).map((b) => [a.text, b.text])).slice(0, MOST),
    under: whole.filter(isUnder).slice(0, MOST).map(({ text }) => text),
    scrolls: scrolls.slice(0, MOST).map(({ textContent }) => short(textContent)),
    tooWide: Math.max(0, scrollWidth - innerWidth),
    tooHigh: Math.max(0, scrollHeight - innerHeight),
  }
}
