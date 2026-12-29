---
name: e-ink-pages
description: Rules for web pages on e-ink screens, measured and seen on real ones. Text sizes in millimetres, black and white without grey text, what changes and when, touch, long lists, the keyboard, screens that only fetch a picture. Use when making, changing or judging a page or dashboard for an e-ink screen, such as one for Aplat, a TRMNL, a reTerminal or a Kindle.
---

# Pages for e-ink

Read this before you make or change a page. `/kit/kit.css` has the sizes, `/kit/blocks.js` the blocks: read the comment of each block you use. They are there for every page in Aplat, in `aplat dev` too.
**(not tried)**: reckoned, or from others. Nobody has looked at it on the device yet.

## First

1. **One thing leads**, large enough to see from the door. Two or three things follow. The rest does not go on the page.
2. **At most one black area**: what leads, or what needs someone now. Buttons do not count.
3. **Nothing moves by itself, and what fits does not move at all.** When a list misses by a row or two, make the rows closer. What still does not fit is left out, and the page says how much: "3 more". On a screen that one can touch it turns instead, see Long lists. `list`, `timeline` and `days` do both.
4. A page stands on any screen. Set the layout for `[data-shape=wide]`, `low` (7.5 inch) and `tall`, and look at all three.

## Text

| Read from | Smallest text | In the kit |
|---|---|---|
| Arm's length, 0.5 m | 4 mm, never less | `small` |
| Standing before it, 0.65 m | 5.5 mm | normal text |
| 1 m | 8.4 mm | `:root { --metres: 1 }`, all sizes follow |
| 2 m | 13.4 mm, better 17 | `h1` with `--metres: 1`, or `number` |

- This is the size of the font. It comes from 16 to 21 arc minutes for a capital **(not tried)**.
- Sizes only in `em` or `calc(5 * var(--mm))`. Never in pixels: they are 0.11 mm on one screen and 0.2 on another.
- `font-weight: var(--medium)` for text and `var(--bold)` for what matters, never a number: at these all stems of a letter are equally wide on the ink. Thin letters break up in black and white. About 28 letters fit on a line of a 6 inch screen, 55 on 7.5 inch.

- **What someone else wrote can be ten times as long.** The kit ends headings, `p`, `small`, `b` and the blocks with … after `--lines` lines: 2 or 3, set another number in the page where there is less room. The longest part gives way, so put a time or a name in an element of its own or first. Text that stands loose in a `div` is not shortened.
- A title with something short at the right goes in `main > header`: `<header><h1>…</h1><p>Ready at 18:30</p></header>`.

## Black, white and grey

- Text is black on white, or white on black. **Never grey text**: with two shades everything lighter than the middle disappears. Quiet text is smaller, not lighter.
- Grey is only for photos. `picture` makes dots of a photo where `screen.shades` is 2, and a screen that can turns those grey by itself once nothing changes there. So give it the photo as it is, and put nothing over it that changes.
- No shadows, see-through colours, gradients or blur. Lines of `var(--line)`; a thinner one can vanish.
- Two series in one chart differ in form, not in shade: a full shape, a line, open bars.
- How dark a photo of dots looks on the panel is a guess (`GAMMA` in `picture.js`) **(not tried)**.

## Change

- The panel shows about three changes a second, and each leaves a trace. A page that changes once a minute is lively enough.
- **No motion**: no transitions, spinners, seconds or moving text. Something new is there at once.
- Keep things in their place: rows of the same height, digits of the same width. Then little changes and little is redrawn.
- **Where `screen.isLive` is false, the screen fetches a picture every 15 minutes or so.** No clock there and no "in 12 minutes": say the day, and "leave at 08:10".
- Ask as seldom as the data changes: doors 30 to 60 seconds, a calendar 600, prices and weather 1800.

## Touch

- Use `button`, or `does` in a `list`. They draw nothing, or only text, where `screen.touch` is false. The page must make sense without them.
- At least 12 mm high for a row and 14 for a button, 3 mm between buttons, 20 for what is pressed with wet hands. The kit does the first two.
- A pressed button turns black at once and stays so until it is done. The word says what happens: "Play", not "OK". No swiping as the only way.

## Long lists, typing and holding

The server gives all three to every page. There is nothing to load.

- **Long lists:** put `overflow-y: auto` on an ordinary element with a height, or `overflow-x: auto` for one that goes sideways. **There is never a scrollbar.** `scroll-snap-type` says which of two ways it goes:
  - **It turns.** This is the usual one, a page says nothing for it. One finger up or down shows the next whole rows, once for each time it goes over the glass. Nothing is cut in half, and the last page ends with the last row. Dots say where one is, `3/12` when there are more than nine, and a tap on them turns too.
    - A row is an `li`, a `button`, a `p`, anything with text of its own, or what has `break-inside: avoid`. A heading, or what has `break-after: avoid`, stays with what is under it.
    - The dots stand in the margin at the right when there are 10.5 mm free, else in the list itself, below its rows. Leave as much free under one that goes sideways. A frame around the list goes on the element around it.
    - Put all rows in it, else the number of dots is wrong.
  - **It is free**, with `scroll-snap-type: none`: it goes with the finger, one to one, and stops where that stops. For what has no rows, like a strip of hours. Give it a height at which the last row is cut in half, for nothing else says that there is more. The glass shows two or three pictures a second of it, so nothing that sticks, and nothing that must be read on the way.
  - That finger presses, clicks and holds nothing, and the page hears only the usual `scroll`.
  - A page that draws itself anew gives it a name: `data-scroll="week"`. Then it stays where it was. Another name begins at the start. The blocks of the kit do this.
  - What needs the finger itself, like a slider of your own, has `touch-action: none`, or `pan-y` when it goes sideways in a list that goes up and down.
  - What people need most is on the first page.
- **Typing:** put an ordinary `<input>` in the page. A tap on it brings the keyboard, a tap elsewhere takes it away. The page moves up when the field would be under it. Give the field a `name`: then `page` keeps it, with what was typed, when it draws again. It must not be in a shadow root.
  - `type` is `text`, `search`, `password`, `email`, `url`, `tel` or `number`. The last two show only digits, and so does `inputmode="numeric"` or `"decimal"`. The keys do not say what the number is for, so the page does. `inputmode="none"` shows no keyboard.
  - `enterkeyhint` is the word on the black key: any short one, like `Add` or `Connect`. `next` goes to the next field.
  - `list` with a `<datalist>` gives up to three words to choose from. It is read again at each letter. In a `text` the chosen word takes the place of the word before the cursor, or of more words when it begins with those, elsewhere of all that was typed.
  - Listen to `input` for each letter and to `change` for the end. The black key also sends the `submit` of a `<form>`: always `preventDefault` that. To keep the keyboard, for one thing after another, `preventDefault` the `keydown` of `Enter`.
  - Which letters it has is a setting of the screen, not of the page.
  - On a screen with a microphone one can speak too, in a `text` or `search`. The page does nothing for it: `input` comes only when words are sure, as if they were typed. The field may have more in it until then. Names in the `<datalist>`, and the words in them, are understood better, so put there what someone may ask for.
  - The field with the cursor gets a thick line. `:focus` changes that.
- **Holding:** `data-hold="lamp"` on a button. `addEventListener('hold', ({ detail }) => …)` gets `lamp`, once, after about half a second, while the finger is still there. Lifting it is no click. It does not come when the finger moves, or for a palm. **A tap with two fingers is the same at once**, where the first one landed, and never on a slider. Nobody sees that something can be held, so what it opens must also be there with a tap.

## Little space

In this order: leave out the second line, then the least important block, then show fewer rows. **Never make the text smaller.** On a `tall` screen a table becomes a list.

## True

- Every block gets `from`, the answer it is made of. Then it says "from 10:40" when that is old, and why when there is none. A wrong time is worse than none.
- Check `answer?.` before you use it, and what stands there when a list is empty: "Nothing planned", not a blank.
- A person turns from one dashboard to the next with the buttons, or two fingers left or right, and the server draws the dots: leave the middle of the lowest 10 mm free.
- **Three fingers up go Home** from everywhere: to the first page of the first dashboard, without the keyboard or a message that covers it. A page does nothing for it, but one with pages of its own says so as below. Something that runs, like a timer, goes on, and nothing asks. A page that needs that gesture itself: `addEventListener('gesture', (event) => { if (event.detail.fingers === 3 && event.detail.direction === 'up') event.preventDefault() })`.
- Does your page have pages of its own? `aplat.pages(count, at, (to) => show(to))` at the start and at every change of page (`at` counts from 0): then those turn first.
- What a page stores is gone after a restart. For something small that has to stay: `await aplat.keep('tiles', [...])`, and `await aplat.kept('tiles')` at the start, null when there is nothing. It is for this dashboard on this screen, and other versions of the page get it too.
- A timer is heard with `aplat.ring([end])`: always all moments, in milliseconds, at which one ends, `[]` for none. The server rings, also when the page is gone.
- `"alone": ["", "?page=week"]` in `aplat` of `package.json` names up to three addresses of the page that are useful without the server. The screen keeps three pages of all its dashboards together, the first of each before the others, and its left and right button turn them while the server is away. Leave it out for only the start.
- The time goes in `clock` and `countdown`: they go on without the server. What is wrong later goes in `until`: the date, "today", "tonight".
- What differs in each home, like names, a lamp or a town, is a choice and never in the page: `"choices": { "lamp": { "ask": "Which lamp", "from": ["ha", "states", { "kind": "light" }] } }` in `aplat` of `package.json`, and `choices.lamp` in `asks`, `draw` and `does`: `{ id, name }`, or `null` until someone chose, so write `choices.lamp?.id`. Others are `"of": ["Monday", "Sunday"]` (the first is the usual one), `"files": "image"` for own pictures, and only an `"example"` for a text. `ask` is a few words that anyone understands.
- A page that shows every room, lamp or speaker of a home names none of them: `"things": { "lights": { "kind": "light", "can": ["dim"], "many": true } }` in `aplat` of `package.json`. `window.home.listen(({ things }) => ...)` then has them all, each with its `label`, `area` and `floor`, null when the home does not say, and new ones come by themselves. `act(name, 'dim', 40)` changes one. The kinds are light, cover, climate, fan, media, weather, calendar, list and meals. Draw it for 60 lamps in 14 rooms, for three lamps without a room, and for none.
- Never put example data in the page or its folder: in Demo Aplat has a whole home that does not exist.
- Look at it with nothing in the lists, with a lot, with very long texts and with the app away: Demo has all of that.
- Look at the pictures before you say that it is done. What do I see first? What would nobody miss?
