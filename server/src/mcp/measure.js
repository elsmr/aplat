/**
 * Runs inside the page, so it can use nothing from outside of itself. Finds text that is smaller than `smallest` pixels, text that
 * is cut off, what does not fit, and files that are not there.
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
  const page = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }

  const seen = rootsIn(document.documentElement).flatMap(textsIn).flatMap((node) => {
    const element = node.parentElement ?? node.getRootNode().host
    if (!element || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || ['SCRIPT', 'STYLE', 'TITLE'].includes(element.tagName)) return []
    const range = document.createRange()
    range.selectNodeContents(node)
    const boxes = [...range.getClientRects()].filter(({ width, height }) => width > 1 && height > 1)
    if (!boxes.length) return []
    const size = parseFloat(getComputedStyle(element).fontSize) * scaleOf(element)
    const clips = []
    for (let one = element; one && one !== document.body && one !== document.documentElement; one = parentOf(one)) {
      if (/hidden|clip/.test(getComputedStyle(one).overflow) && !one.ownerSVGElement) clips.push(one.getBoundingClientRect())
    }
    return [{ text: short(node.data), size: Math.round(size * 10) / 10, isCut: [page, ...clips].some((box) => boxes.some((text) => isCutBy(text, box, size))) }]
  })
  const { scrollWidth, scrollHeight } = document.scrollingElement ?? document.documentElement
  const scrolls = [...document.querySelectorAll('body *')].filter((element) => {
    const { overflowX, overflowY } = getComputedStyle(element)
    const can = (how) => ['auto', 'scroll'].includes(how)
    return (can(overflowY) && element.scrollHeight > element.clientHeight + 1) || (can(overflowX) && element.scrollWidth > element.clientWidth + 1)
  })
  const missing = performance.getEntriesByType('resource').filter(({ responseStatus }) => responseStatus >= 400)
  return {
    missing: missing.slice(0, MOST).map(({ name }) => decodeURIComponent(new URL(name).pathname.slice(1))),
    small: seen.filter(({ size }) => size < smallest).slice(0, MOST),
    cut: seen.filter(({ isCut }) => isCut).slice(0, MOST),
    scrolls: scrolls.slice(0, MOST).map(({ textContent }) => short(textContent)),
    tooWide: Math.max(0, scrollWidth - innerWidth),
    tooHigh: Math.max(0, scrollHeight - innerHeight),
  }
}
