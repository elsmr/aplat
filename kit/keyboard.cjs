/**
 * The keyboard at the bottom of the screen, for every `<input>` that someone taps. How it looks is in `keyboard.css`.
 *
 * The server puts this into every page before its own scripts, as it does with `preload.cjs`. A page that had to load it could forget to, and one at a
 * `url` has no `/kit/`. It runs apart from the scripts of the page: only so can it tell the server where the keys are, without giving a page a way to do that.
 */
const LAYOUTS = { QWERTY: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'], AZERTY: ['azertyuiop', 'qsdfghjklm', 'wxcvbn'] }
/** Two pages, so that every sign of a password has a key. The lowest row is the same, and does not change on the glass. */
const SIGNS = [['1234567890', '-/:;()€&@"', '.,?!\'+*='], ['[]{}#%^\\|~', '_<>$£`°§«»', '.,?!\'+*=']]
/** What holding a key offers. */
const ACCENTS = { e: 'éèêë', a: 'àâäá', u: 'ùûüú', i: 'ïîí', o: 'öôó', c: 'ç', n: 'ñ' }
/** The lowest left key where only a number is asked. */
const BESIDE_ZERO = { number: '.', decimal: ',', numeric: '', tel: '+' }
const TYPES = ['text', 'search', 'number', 'password', 'email', 'url', 'tel']
const MOST_WORDS = 3
/** Milliseconds that a short word about the microphone stays. */
const NOTE_FOR = 2000
const ICONS = {
  shift: '<path d="M9 19a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-6a1 1 0 0 1 1-1h3.293a.707.707 0 0 0 .5-1.207l-7.086-7.086a1 1 0 0 0-1.414 0l-7.086 7.086a.707.707 0 0 0 .5 1.207H8a1 1 0 0 1 1 1z"/>',
  mic: '<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>',
  back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  rub: '<path d="M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z"/><path d="m12 9 6 6"/><path d="m18 9-6 6"/>',
}
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escape = (text) => text.replace(/[&<>"]/g, (one) => ESCAPES[one])
const bare = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const plain = (text) => bare(text).trim()

/** The words to choose from: first those that begin with what was typed, then those that have it elsewhere. Accents do not matter. */
const wordsFor = (words, typed) => {
  const wanted = plain(typed)
  const found = words.filter((word) => word !== typed && plain(word).includes(wanted))
  const isFirst = (word) => plain(word).startsWith(wanted)
  return [...found.filter(isFirst), ...found.filter((word) => !isFirst(word))].slice(0, MOST_WORDS)
}

/** What the words to choose are looked up by: in a text the word before the cursor, else all that was typed. */
const wordIn = ({ type, value, selectionStart }) => (type === 'text' ? value.slice(0, selectionStart).match(/\S*$/)[0] : value)
const SPOKEN = ['text', 'search']
/** Spoken words as they go in after what is `before`: with a space, and in the middle of a text without a capital. */
const spoken = (text, before, words) => {
  const known = words.find((word) => plain(word) === plain(text))
  const isStart = !before.trim() || /[.!?]\s*$/.test(before)
  return (/\S$/.test(before) ? ' ' : '') + (known ?? (isStart ? text : text.replace(/^\p{Lu}(?=\p{Ll})/u, (one) => one.toLowerCase())))
}
/** What a chosen word takes the place of: the same, or in a text as many words before the cursor as it begins with. */
const replacedBy = (word, field) => {
  const last = wordIn(field)
  if (field.type !== 'text') return last
  const before = field.value.slice(0, field.selectionStart)
  const ends = [...before.matchAll(/(?<!\S)\S/g)].map(({ index }) => before.slice(index))
  return ends.find((end) => bare(word).startsWith(bare(end))) ?? last
}

const button = (does, text, look = '', isOn = false) => `<button data-does="${does}" class="${look}"${isOn ? ' aria-pressed="true"' : ''}>${text}</button>`
const icon = (name) => `<svg viewBox="0 0 24 24">${ICONS[name]}</svg>`
const key = (sign) => `<button data-key="${escape(sign)}">${escape(sign)}</button>`
const rub = '<button data-does="rub" data-hold="clear" class="big">' + icon('rub') + '</button>'
/** All that was just spoken goes with one tap. */
const back = button('back', icon('back'), 'big')

const none = '<span></span>'
/** The last two at the right are where the letters have them too. */
const pad = (beside, go) => `<div class="pad">${[
  ...[...'123'].map(key), none, ...[...'456'].map(key), none, ...[...'789'].map(key), rub, none, key('0'), beside ? key(beside) : none, button('go', escape(go), 'go'),
].join('')}</div>`

const letters = ({ words, layout, isUpper, signs, more, go, hears, voice, heard }) => {
  const letter = (sign) => {
    const [shown, others = ''] = [sign, ACCENTS[sign]].map((text) => (isUpper ? text?.toUpperCase() : text))
    return `<button data-key="${escape(shown)}"${others && ` data-hold="${escape(others)}"`}>${escape(shown)}</button>`
  }
  const rows = (SIGNS[signs] ?? LAYOUTS[layout]).map((row) => [...row].map(letter).join(''))
  return `${words ? `<div class="words">${words.map((word) => `<button data-word="${escape(word)}">${escape(word)}</button>`).join('')}</div>` : ''}
  <div class="keys">${rows[0]}</div><div class="keys inner">${rows[1]}</div>
  <div class="keys">${signs === null ? button('shift', icon('shift'), 'big', isUpper) : button('others', signs ? '123' : '#+=', 'big small')}${rows[2]}${heard ? back : rub}</div>
  <div class="keys">${button('signs', signs === null ? '123' : 'abc', 'big small')}${hears ? button('listen', icon('mic'), '', voice === 'over') : ''}<button data-key=" " class="space"></button>${key('.')}${button('go', escape(go), 'go')}</div>
  ${voice === 'on' ? `<button data-does="enough" class="voice">${icon('mic')}Listening</button>` : ''}${voice?.note ? `<button data-does="quiet" class="voice note">${escape(voice.note)}</button>` : ''}
  ${more ? `<div class="more" style="--at:${more.at}px;--below:${more.below}px;--count:${more.signs.length}">${[...more.signs].map(key).join('')}</div>` : ''}`
}

const start = (ipcRenderer) => {
  const host = Object.assign(document.createElement('div'), { popover: 'manual' })
  const root = host.attachShadow({ mode: 'open' })
  const sheet = new CSSStyleSheet()
  root.adoptedStyleSheets = [sheet]
  /** What is typed in and how the keys are now, null while there is no keyboard. */
  let typing = null
  let shown = ''
  let isPressed = false

  const isTyped = (field) => field?.matches?.('input') && TYPES.includes(field.type) && field.inputMode !== 'none' && !field.readOnly && !field.disabled
  const goOf = (field) => {
    const word = field.getAttribute('enterkeyhint') || (field.type === 'search' ? 'search' : 'done')
    return word[0].toUpperCase() + word.slice(1)
  }
  /** The list of a field, without the menu that the browser itself would show. */
  const hideList = (field) => {
    if (!field.list) return
    field.dataset.words = field.getAttribute('list')
    field.removeAttribute('list')
  }
  const wordsOf = (field) => {
    const { words } = field.dataset
    if (field.type === 'password' || words === undefined) return null
    return wordsFor([...document.getElementById(words)?.options ?? []].map((one) => one.value), wordIn(field))
  }

  const draw = () => {
    const { field } = typing
    const beside = BESIDE_ZERO[field.inputMode] ?? BESIDE_ZERO[field.type]
    const next = beside === undefined ? letters({ ...typing, words: wordsOf(field), go: goOf(field) }) : pad(beside, goOf(field))
    if (next !== shown) root.innerHTML = next
    shown = next
  }
  const set = (change) => {
    typing = { ...typing, ...change }
    draw()
  }
  const holderOf = (field) => field.closest('dialog') ?? document.documentElement
  /** Moves the page up when the keyboard would lie over the field. */
  const place = () => {
    const holder = holderOf(typing.field)
    if (host.parentNode !== holder) {
      holder.append(host)
      host.showPopover()
    }
    const { top } = host.getBoundingClientRect()
    holder.style.translate = ''
    const field = typing.field.getBoundingClientRect()
    const over = Math.min(field.bottom + typing.mm * 3 - top, field.top)
    if (over > 0) holder.style.translate = `0 ${-Math.ceil(over)}px`
    ipcRenderer.send('keys:at', Math.round(top))
  }
  const close = () => {
    if (!typing) return
    holderOf(typing.field).style.translate = document.documentElement.style.translate = ''
    typing = null
    shown = ''
    root.replaceChildren()
    host.remove()
    ipcRenderer.send('keys:at', null)
  }
  const open = async (field) => {
    if (typing?.field === field) return
    hideList(field)
    const { look, layout, mm, hears } = await ipcRenderer.invoke('keys:open')
    if (document.activeElement !== field) return
    if (typing) holderOf(typing.field).style.translate = ''
    sheet.replaceSync(look)
    host.style.setProperty('--mm', `${mm}px`)
    typing = { field, mm, layout, isUpper: false, signs: null, more: null, hears: hears && SPOKEN.includes(field.type) && !['email', 'url', 'tel'].includes(field.inputMode), voice: null, heard: 0, before: '', sure: '', written: null }
    draw()
    place()
  }
  /** Follows where the page types now. Only after the finger is done: a page that moves back under it would not get its click. */
  const settle = () => {
    const now = document.activeElement
    if (!typing || isPressed || now === typing.field) return
    if (isTyped(now)) open(now)
    else close()
  }

  const nextOf = (field) => {
    const all = [...(field.form ?? document).querySelectorAll('input')].filter((one) => isTyped(one) && one.checkVisibility())
    return all[all.indexOf(field) + 1]
  }
  /** Like Enter. A page that prevents it does the rest itself, and the keyboard stays. */
  const go = () => {
    const { field } = typing
    const enter = { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true, composed: true }
    const isOurs = field.dispatchEvent(new KeyboardEvent('keydown', enter))
    field.dispatchEvent(new KeyboardEvent('keyup', enter))
    if (!isOurs) return draw()
    const next = field.enterKeyHint === 'next' && nextOf(field)
    if (next) return next.focus()
    field.blur()
    close()
    field.form?.requestSubmit()
  }
  const change = (command, text) => document.execCommand(command, false, text)
  const allWords = ({ dataset }) => [...document.getElementById(dataset.words)?.options ?? []].map((one) => one.value).filter(Boolean)
  const listen = async () => {
    const { field } = typing
    if (typing.voice) return
    set({ voice: 'on', before: field.value.slice(0, field.selectionStart), sure: '', written: null })
    const problem = await ipcRenderer.invoke('voice:listen', allWords(field))
    await typing?.written
    await ipcRenderer.invoke('voice:type', '', '')
    if (typing?.field !== field || document.activeElement !== field) return
    if (typing.sure) return set({ voice: null, heard: typing.sure.length })
    const voice = { note: problem ?? 'Nothing heard' }
    set({ voice })
    setTimeout(() => { if (typing?.voice === voice) set({ voice: null }) }, NOTE_FOR)
  }
  /** Only the first piece has to fit to what was there. */
  const write = ({ sure, maybe }) => {
    if (!typing?.voice || document.activeElement !== typing.field) return
    const { before, field } = typing
    const add = (piece, sure) => (piece && (sure ? ` ${piece}` : spoken(piece, before, allWords(field))))
    const now = typing.sure + add(sure, typing.sure)
    typing = { ...typing, sure: now, written: ipcRenderer.invoke('voice:type', now.slice(typing.sure.length), add(maybe, now)) }
  }
  const does = {
    go,
    listen,
    enough: () => ipcRenderer.send('voice:enough'),
    quiet: () => set({ voice: null }),
    back: () => {
      const { field, heard } = typing
      field.setSelectionRange(field.selectionStart - heard, field.selectionStart)
      change('delete')
      set({ heard: 0 })
    },
    rub: () => change('delete'),
    shift: () => set({ isUpper: !typing.isUpper }),
    signs: () => set({ signs: typing.signs === null ? 0 : null, isUpper: false }),
    others: () => set({ signs: 1 - typing.signs }),
  }
  const press = ({ dataset }) => {
    if (document.activeElement !== typing?.field) return close()
    if (typing.voice === 'over') return
    if (dataset.key !== undefined) {
      change('insertText', dataset.key)
      return set({ isUpper: false, more: null, heard: 0 })
    }
    if (dataset.word !== undefined) {
      const { field } = typing
      if (field.type === 'text') field.setSelectionRange(field.selectionStart - replacedBy(dataset.word, field).length, field.selectionStart)
      else field.select()
      change('insertText', dataset.word)
    }
    set({ more: null, heard: dataset.does === 'back' ? typing.heard : 0 })
    does[dataset.does]?.()
  }

  root.addEventListener('pointerdown', (event) => event.preventDefault())
  root.addEventListener('mousedown', (event) => event.preventDefault())
  /** A page can reach the keys too, and click them. That is no finger. */
  root.addEventListener('click', ({ target, isTrusted }) => {
    const pressed = target.closest('button')
    if (pressed && isTrusted) press(pressed)
  })
  root.addEventListener('hold', ({ target, detail }) => {
    if (detail === 'clear') {
      typing.field.select()
      return change('delete')
    }
    const { left, top, width } = target.getBoundingClientRect()
    set({ more: { signs: detail, at: Math.round(left + width / 2), below: Math.round(host.getBoundingClientRect().bottom - top) } })
  })
  /** What happens on the keys is nothing for the page. */
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mousemove', 'mouseup', 'click']) host.addEventListener(type, (event) => event.stopPropagation())

  ipcRenderer.on('voice:news', (_, news) => write(news))
  ipcRenderer.on('voice:over', () => { if (typing?.voice === 'on') set({ voice: 'over' }) })

  const lifted = () => {
    isPressed = false
    setTimeout(settle)
  }
  addEventListener('pointerdown', (event) => {
    isPressed = true
    const [target] = event.composedPath()
    if (isTyped(target)) hideList(target)
  }, true)
  for (const end of ['pointerup', 'pointercancel']) addEventListener(end, lifted, true)
  addEventListener('focusout', () => setTimeout(settle), true)
  addEventListener('click', (event) => {
    const [target] = event.composedPath()
    if (isTyped(target)) setTimeout(() => { if (document.activeElement === target) open(target) })
  }, true)
  addEventListener('input', ({ target }) => { if (target === typing?.field) draw() }, true)
}

module.exports = { LAYOUTS, SIGNS, replacedBy, spoken, wordIn, wordsFor }
if (process.type === 'renderer') start(require('electron').ipcRenderer)
