/**
 * The bar around the emulator, and the only thing that can open the real home. The page of the dashboard and its emulator are of another
 * origin, so they cannot press anything here, read the key, or ask for Live by themselves. They only get what goes through `pass`.
 */
/** The first is the real home, and only there for who did `aplat login`. All others are made up. */
const LIVE = 'live'
const STATES = { usual: 'Demo', empty: 'Demo, nothing in it', many: 'Demo, a lot', long: 'Demo, long words', away: 'Demo, apps away', [LIVE]: 'Live' }
const find = (id) => document.getElementById(id)
const frame = document.querySelector('iframe')

/** The terminal gives it behind the #, where no server and no other page sees it. Another program on this computer does not have it. */
const key = location.hash.slice(1) || sessionStorage.getItem('key') || ''
if (key) sessionStorage.setItem('key', key)
history.replaceState(null, '', location.pathname + location.search)
const ask = (path, options = {}) => fetch(path, { ...options, headers: { 'x-aplat-key': key } })

const { title, screens, page, home, wants } = await (await ask('/about.json')).json()
const asked = new URLSearchParams(location.search)
const fill = (id, all, chosen) => find(id).append(...Object.entries(all).map(([value, text]) => new Option(text, value, false, value === chosen)))
// Live is never where one begins.
let state = Object.hasOwn(STATES, asked.get('state')) && asked.get('state') !== LIVE ? asked.get('state') : 'usual'
const { [LIVE]: real, ...made } = STATES
fill('state', home ? { ...made, [LIVE]: real } : made, state)
fill('screen', screens, asked.get('screen'))
document.title = document.querySelector('h1').textContent = title

/** The stream from the home for the page that is there now. */
let open = null
const end = () => {
  open?.stop.abort()
  open = null
}
const show = () => {
  end()
  const query = new URLSearchParams({ screen: find('screen').value, state: state === LIVE ? 'usual' : state, ...(state === LIVE && { live: '1' }), ...(asked.has('at') && { at: asked.get('at') }) })
  frame.src = `${page}/aplat/?${query}`
  find('state').value = state
}

/** Everything for the page of now, until another one begins or the person chooses Demo. */
const begin = async () => {
  end()
  const mine = open = { stop: new AbortController(), id: null }
  const say = (told) => { if (open === mine) frame.contentWindow.postMessage({ aplat: told }, page) }
  try {
    const answer = await ask('/live', { signal: mine.stop.signal })
    if (!answer.ok) return say({ ended: (await answer.json()).problem, isOver: true })
    const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader()
    let text = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      const lines = (text + value).split('\n')
      text = lines.pop()
      for (const line of lines.filter(Boolean)) {
        const told = JSON.parse(line)
        if (told.id) mine.id = told.id
        say(told)
      }
    }
  } catch { /* It went away, or something else is shown now. */ }
  say({ ended: null, isOver: false })
}
let last = Promise.resolve()
/** What the page says, in its order. */
const pass = (told) => {
  const mine = open
  last = last.then(async () => {
    if (!mine?.id || open !== mine) return
    const { ok } = await ask(`/live?id=${mine.id}`, { method: 'POST', body: JSON.stringify(told) }).catch(() => ({ ok: false }))
    if (!ok && told.n) frame.contentWindow.postMessage({ aplat: { n: told.n, answer: { problem: 'This did not get to your Aplat. Is it too much at once?' } } }, page)
  })
}
addEventListener('message', ({ source, origin, data }) => {
  if (state !== LIVE || source !== frame.contentWindow || origin !== page) return
  if (data?.begin) void begin()
  else if (data?.aplat) pass(data.aplat)
})

const answerOf = () => new Promise((resolve) => {
  find('words').textContent = `Do you trust the code of this dashboard? In Live it uses ${home}, and what it reads there it could send away.`
  find('wants').textContent = wants
  find('question').hidden = false
  find('yes').focus()
  find('yes').onclick = () => resolve(true)
  find('no').onclick = () => resolve(false)
})
find('screen').onchange = () => {
  asked.set('screen', find('screen').value)
  history.replaceState(null, '', `?${asked}`)
  show()
}
find('state').onchange = async () => {
  const wish = find('state').value
  if (wish === LIVE) {
    find('state').value = state
    const { isTrusted, problem } = await (await ask('/trust')).json()
    if (problem) {
      find('words').textContent = problem
      find('wants').textContent = ''
      find('question').hidden = false
      find('yes').hidden = true
      find('no').onclick = () => { find('question').hidden = true }
      return
    }
    const isYes = isTrusted || await answerOf()
    find('question').hidden = true
    if (!isYes) return
    if (!isTrusted) await ask('/trust', { method: 'POST' })
  } else {
    asked.set('state', wish)
    history.replaceState(null, '', `?${asked}`)
  }
  state = wish
  show()
}
show()
