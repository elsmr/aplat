# Screen server

Keeps one web page open per screen and sends only what changes, in black and white. Touches and buttons on the screen go back to the page.

## Start

```sh
pnpm install
cp screens.example.json screens.json   # then put your screens in it
pnpm start
```

`screens.json` is not in git, because it holds the keys.

| Setting | What it is |
|---|---|
| `port` | where the screens connect: `ws://<this computer>:<port>/screen` |
| `screens` | one entry per screen: `id`, `name`, `key` and `url` of its page. Make a key with `openssl rand -hex 32`; the screen needs the same one. `model` is `reterminal-e1003` unless you say otherwise; `src/panels/panel.ts` has the list |
| `pretend` | the page for the pretend screen. Leave it out to switch it off. For another model, write `{ "url": "...", "model": "trmnl" }` |
| `home` | what pages may see and change in Home Assistant, see below. Can be left out |

Restart the server after a change. `pnpm start <file>` reads the settings from another file.

## Without a device

Open http://127.0.0.1:4180/pretend on the computer that runs the server. It works like a real screen: the mouse is a finger, with Shift it is two, and on a touch screen every finger counts. The left and right arrow keys and Escape are the buttons. Other computers cannot open it.

## See what is on a screen

On the computer that runs the server, with the `id` of a screen (the pretend screen is `pretend`):

| Address | What it is |
|---|---|
| http://127.0.0.1:4180/screens/kitchen/page.png | the page now |
| http://127.0.0.1:4180/screens/kitchen/sent.png | what the server believes the screen shows |
| http://127.0.0.1:4180/screens/kitchen/chip.png | read back from the display chip. The log and the header `x-different-pixels` say in how many pixels it differs from `sent.png`. The screen gets nothing new while this runs |

`POST /screens/kitchen/touch` acts as if someone touched the screen. It takes a list like `[{"fingers": [{"id": 0, "x": 300, "y": 200, "size": 20}], "ms": 0}, {"fingers": [], "ms": 50}]`: all fingers that are on the screen at that moment, and in `ms` the pause before it. `pnpm look kitchen 5` taps through the prototype for five minutes and compares the three pictures after each rest.

## Pages

- A page gets as many pixels as the model of its screen has: 1872 x 1404 on the reTerminal E1003. Everything at least half as bright as white becomes white, the rest black.
- One finger arrives as a mouse, once it is clear what it does. A quick tap is down and up at once, after 120 ms the page sees it pressed, and after 3 mm it is a drag, which never clicks. Dragging does not scroll.
- Two or three fingers never click. When their direction is sure, `window` gets an event `gesture` with in `detail`: `direction` (`left`, `right`, `up`, `down`), `edge` (`left`, `right`, `top`, `bottom` when they came from there, else null) and `fingers`. An event `fingers` with `detail.phase` `start` or `end` tells when they are on the screen. Four or more are a palm and do nothing.
- The buttons arrive as ArrowLeft, ArrowRight and Escape.
- A page cannot leave its address, open windows, ask for permissions or save files. What it stores is gone after a restart of the server.
- When a page crashes or does not load, the screen keeps the last picture and the server tries again, after 1 second first and later every minute.

## Home Assistant

1. Put `{ "url": "http://homeassistant.local:8123", "token": "..." }` in a file outside git.
2. `pnpm home <that file>` lists what is in the home. It only looks.
3. Choose, and add this to the settings:

```json
"home": {
  "access": "home.json",
  "mayChange": false,
  "allowed": {
    "kitchen.counter": { "id": "light.example_counter", "can": ["switch", "dim"] },
    "weather": { "id": "weather.example" }
  }
}
```

4. Add `"home": true` to each screen whose page may use it. For the pretend screen, write `"pretend": { "url": "...", "home": true }`.

Pages only know the short names. Nothing outside the list reaches them, and the server refuses everything else they ask. They can see lights, covers, climate, media players, sensors, weather and calendars, and change only lights. Nothing at all changes until `mayChange` is `true`. Locks, alarms, scenes, scripts, cameras and people cannot be in the list, and a garage door is never shown.

In the page:

```js
const stop = home.listen(({ isAway, at, things }) => draw(things['kitchen.counter'])) // { kind: 'light', label, isThere, isOn, level }
await home.act('kitchen.counter', 'dim', 40) // or 'switch', true
```

`listen` calls at once and at every change. When Home Assistant is away, the last data stays, `isAway` is true and `at` says from when it is. `act` may be called as often as you like: only the newest value goes out, at most 5 times a second. It says that the wish was sent, not that it worked: `things` shows what really happened. Weather and calendars also have `oldSince`: null, or the moment at which they were last known to be right.

## Test

`pnpm test` checks the parts, then runs everything in Electron with a pretend screen. It uses ports 4188 and 4189.

`src/areas.ts` decides what to send: pure functions, start reading there.
