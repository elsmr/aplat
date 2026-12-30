# eink-emulator

Shows any page as an e-ink device would: its colours, how fast the ink moves, what one sees meanwhile and what traces stay. The devices are those of [`eink-devices`](../eink-devices/README.md), or one that you describe. It knows no server.

```ts
import { change, look, newGlass } from '@elsmr/eink-emulator'
import { known, readDevice } from '@elsmr/eink-emulator/device'

// A TRMNL with a wider glass. What is described is checked once, here.
const device = readDevice({ ...known.trmnl, width: 960 })
const area = { x: 0, y: 0, width: 960, height: 480 }
const black = new Uint8Array(960 * 480 / 8)
const glass = change(newGlass(device), { kind: 'plain', area, pixels: black }, 0)
for (const ms of [0, 30, 60, 300]) console.log(`${ms} ms: ${look(glass, ms).slice(0, 3).join(' ')}`)
// 0 ms: 160 160 155, 30 ms: 135 135 131, 60 ms: 84 84 82, 300 ms: 53 53 53
```

- `@elsmr/eink-emulator`: the core, without dependencies, for browsers and Node. `newGlass(device)`, then `change(glass, { kind, area, pixels }, at)` and `look(glass, at)`. The same changes at the same times give the same pixels. `inShades` turns a page into the shades of a device, as `pixels` wants them.
- `@elsmr/eink-emulator/canvas.js`: a device in a web page. `openDevice(parent, device, options)` has `change`, and tells `onFingers` and `onButton`. `isFast` does not wait, `showTraces` hides the traces or shows them again. A browser can load it as it is, with `glass.js` beside it.
- `@elsmr/eink-emulator/follow.js`: `followPage(device, change, { greys })` for a page that changes all the time. Its `draw` takes each new picture of it, and the glass follows as a real one does: only what changed, and not before the ink there is done.
- `@elsmr/eink-emulator/device`: `known`, the devices with a glass that we know, and `readDevice`, for one that somebody describes.

## The command

In the root of the project, with the Electron of the server:

```sh
E="server/node_modules/.bin/electron packages/eink-emulator/emulate.ts"
$E https://example.com --device trmnl                        # a window, the mouse is a finger
$E page.html --out picture.png                               # a picture, for tests and agents
$E page.html --device mine.json --out picture.png            # a device of your own
$E old.html new.html --kind plain --out traces.png
$E old.html new.html --kind refresh --ms 94 --out middle.png
```

| Option | What it is |
|---|---|
| `--device` | `reterminal-e1003` unless you say otherwise, `trmnl`, `kindle-paperwhite-3`, or a JSON file that describes one |
| `--out` | write a picture instead of opening a window. It does not wait for the ink |
| `--kind` | with more than one page, how they follow each other: `plain`, `refresh` or `flash` |
| `--ms` | the picture so long after the last change started |
| `--monitor` | pixels per inch of your monitor, for the true size: hold a ruler to it |
| `--light` | 1 is a room in which white paper is as bright as the white of your monitor |

In the window a change goes ahead when the one before is done, and only the first finger reaches the page. The arrow keys are the buttons, Escape cleans the glass.

## How true it is

Nobody could film a real screen, so **no moving picture was compared with a real one**. [`devices.ts`](../eink-devices/devices.ts) says for every number where it is from.

| | Basis |
|---|---|
| Order and length of the pushes, waiting, sleeping, shifted areas of the E1003 | our own firmware and measurements |
| How fast the ink darkens | a measured panel of another maker, and it fits what we judged by eye on ours |
| Paper and ink | datasheets, without the touch glass on top |
| When traces of the E1003 come and go | one test on the glass, judged by eye ([docs/07](../../docs/07-ghosting-and-waveforms.md)) |
| How strong traces are, all of the TRMNL and the Kindle in motion | guesses |
| Cold rooms, traces that fade by themselves, grain, soft edges of pixels, the shine of the glass | not in it |

Five things to compare by eye, the pretend screen (`/pretend?monitor=...&light=1`, with Ghosting on) next to the real one, both with the same dashboard:

1. **Paper:** hold a white sheet next to both. Is the paper of the real one as much darker than the sheet, and its black as grey?
2. **Page turn:** change to another dashboard. Does on both only that move which gets another colour, and is the old page visible afterwards?
3. **Green button:** black, white, picture, together about a second. Is the real one as fast, and does it stay black as long?
4. **Trace:** look at the place where a large black number just changed, in the first two seconds. Is the old one still there, lighter than the paper, and as faint?
5. **Grey:** after a day, is the paper where the clock changes as white as the margin, on both?
