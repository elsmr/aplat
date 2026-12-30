# E-ink emulator

Shows any page as an e-ink device would: its colours, how fast the ink moves, what one sees meanwhile and what traces stay. What a device is like comes from [`eink-devices`](../packages/eink-devices/README.md), so another device is only data. It knows no server.

In the root of the project, with the Electron of the server:

```sh
server/node_modules/.bin/electron emulator/emulate.ts https://example.com --device trmnl       # a window, the mouse is a finger
server/node_modules/.bin/electron emulator/emulate.ts page.html --out picture.png              # a picture, for tests and agents
server/node_modules/.bin/electron emulator/emulate.ts old.html new.html --kind plain --out traces.png
server/node_modules/.bin/electron emulator/emulate.ts old.html new.html --kind refresh --ms 94 --out middle.png
```

| Option | What it is |
|---|---|
| `--device` | `reterminal-e1003` unless you say otherwise, `trmnl` or `kindle-paperwhite-3` |
| `--out` | write a picture instead of opening a window. It does not wait for the ink |
| `--kind` | with more than one page, how they follow each other: `plain`, `refresh` or `flash` |
| `--ms` | the picture so long after the last change started |
| `--monitor` | pixels per inch of your monitor, for the true size: hold a ruler to it |
| `--light` | 1 is a room in which white paper is as bright as the white of your monitor |

In the window a change goes ahead when the one before is done, and only the first finger reaches the page. The arrow keys are the buttons, Escape cleans the glass.

## Parts

- `glass.js`: the core, without dependencies, for browsers and Node. `newGlass(device)`, then `change(glass, { kind, area, pixels }, at)` and `look(glass, at)`. The same changes at the same times give the same pixels. `inShades` turns a page into the shades of a device; the server uses it too.
- `canvas.js`: a device in a web page. `openDevice(parent, device, options)` has `change`, and tells `onFingers` and `onButton`. `isFast` does not wait, `showTraces` hides the traces or shows them again. The pretend screen of the server is this and the messages of the server, and the page of a dashboard in the app has it too.
- `emulate.ts`: the command.

`node --test emulator/test/*.test.js` checks the core.

## How true it is

Nobody could film a real screen, so **no moving picture was compared with a real one**. `devices.ts` says for every number where it is from.

| | Basis |
|---|---|
| Order and length of the pushes, waiting, sleeping, shifted areas of the E1003 | our own firmware and measurements |
| How fast the ink darkens | a measured panel of another maker, and it fits what we judged by eye on ours |
| Paper and ink | datasheets, without the touch glass on top |
| When traces of the E1003 come and go | one test on the glass, judged by eye ([docs/07](../docs/07-ghosting-and-waveforms.md)) |
| How strong traces are, all of the TRMNL and the Kindle in motion | guesses |
| Cold rooms, traces that fade by themselves, grain, soft edges of pixels, the shine of the glass | not in it |

Five things to compare by eye, the pretend screen (`/pretend?monitor=...&light=1`, with Ghosting on) next to the real one, both with the same dashboard:

1. **Paper:** hold a white sheet next to both. Is the paper of the real one as much darker than the sheet, and its black as grey?
2. **Page turn:** change to another dashboard. Does on both only that move which gets another colour, and is the old page visible afterwards?
3. **Green button:** black, white, picture, together about a second. Is the real one as fast, and does it stay black as long?
4. **Trace:** look at the place where a large black number just changed, in the first two seconds. Is the old one still there, lighter than the paper, and as faint?
5. **Grey:** after a day, is the paper where the clock changes as white as the margin, on both?
