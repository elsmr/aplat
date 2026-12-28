/** These run inside a page, so they can use nothing from outside of themselves. */

/** Finds what goes on without the server: clocks, countdowns, and what is only true until a moment. Those come last, because they may lie around the others. */
export const findMarks = () => {
  const FONT = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariantNumeric', 'fontFeatureSettings', 'fontVariationSettings']
  const boxOf = ({ x, y, width, height }) => ({ x, y, width, height })
  const spacingOf = ({ letterSpacing }) => parseFloat(letterSpacing) || 0
  const secondsOf = (at) => Math.floor(Date.parse(at) / 1000)
  const isSeen = (element) => element.checkVisibility() && element.getBoundingClientRect().width > 0
  const live = (element) => {
    const text = [...element.childNodes].find(({ nodeType, data }) => nodeType === 3 && data.trim())
    const signs = text && [...text.data].flatMap((sign, i) => (/[\d:]/.test(sign) ? [[sign, i]] : []))
    const isClock = element.dataset.live === 'clock'
    const said = signs?.map(([sign]) => sign).join('')
    if (!said || (isClock && !/^\d\d:\d\d$/.test(said))) return []
    const style = getComputedStyle(element)
    const places = signs.map(([, i]) => {
      const range = document.createRange()
      range.setStart(text, i)
      range.setEnd(text, i + 1)
      return boxOf(range.getBoundingClientRect())
    })
    return [{
      said, kind: isClock ? 'clock' : said.includes(':') ? 'seconds' : 'minutes', moment: isClock ? 0 : secondsOf(element.dataset.end), places,
      font: Object.fromEntries(FONT.map((name) => [name, style[name]])), size: parseFloat(style.fontSize), spacing: spacingOf(style),
    }]
  }
  const until = (element) => [{ kind: 'until', moment: secondsOf(element.dataset.until), places: [boxOf(element.getBoundingClientRect())], spacing: spacingOf(getComputedStyle(element)) }]
  const all = (name) => [...document.querySelectorAll(`[data-${name}]`)].filter(isSeen)
  return [...all('live').flatMap(live), ...all('until').flatMap(until)].filter(({ moment }) => Number.isFinite(moment))
}

/** Finds what can be touched, and what to say when it does nothing because the server is away: `data-fails`, or made from its name. Only in letters that a screen has, and without what comes from the first number on: that can count down, and a screen stores all of this again when a word is another one. */
export const findTouches = () => {
  const [MOST, MOST_LETTERS] = [24, 40]
  const plain = (text) => text.normalize('NFD').replace(/\s+/g, ' ').replace(/[^ -z]/g, '').trim()
  const beforeNumber = (text) => text.replace(/\S*\d.*/, '').replace(/[^a-z\d)]+$/i, '')
  const nameOf = (element) => {
    const names = [element.getAttribute('aria-label'), element.querySelector('b')?.textContent, element.textContent].map((text) => plain(text ?? '')).filter(Boolean)
    return names.map(beforeNumber).find(Boolean) ?? (names.length ? 'This' : '')
  }
  const saysOf = (element) => {
    if (element.dataset.fails) return plain(element.dataset.fails).slice(0, MOST_LETTERS).trim()
    const [name, end] = [nameOf(element), ' did not work']
    return name ? name.slice(0, MOST_LETTERS - end.length).trim() + end : ''
  }
  return [...document.querySelectorAll('button, a, [role=slider], [data-fails]')].filter((element) => element.checkVisibility()).flatMap((element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect()
    const [x, y] = [Math.max(0, Math.round(left)), Math.max(0, Math.round(top))]
    const [width, height] = [Math.min(innerWidth, Math.round(right)) - x, Math.min(innerHeight, Math.round(bottom)) - y]
    const says = saysOf(element)
    return width > 0 && height > 0 && says ? [{ x, y, width, height, says }] : []
  }).slice(-MOST)
}

/** Shows one sign alone, black on white, `apart` pixels from the edges, over everything else. Gives where it is. */
export const showSign = (font, sign, apart) => {
  const sheet = document.querySelector('#only-sign') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'only-sign' }))
  sheet.style = 'position:fixed;inset:0;z-index:2147483647;background:#fff;color:#000;margin:0;padding:0'
  const text = Object.assign(document.createElement('span'), { textContent: sign })
  Object.assign(text.style, font, { position: 'absolute', left: `${apart}px`, top: '0', margin: '0', padding: '0', lineHeight: 'normal', letterSpacing: '0', whiteSpace: 'pre' })
  sheet.replaceChildren(text)
  const range = document.createRange()
  range.selectNodeContents(text)
  const { x, y, width, height } = range.getBoundingClientRect()
  return { x, y, width, height }
}
