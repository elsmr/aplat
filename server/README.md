# Screen server

Keeps one web page open per screen and sends only what changes, in black and white. Touches and buttons on the screen go back to the page. Screens that wake now and then fetch a picture instead.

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
| `connections`, `things`, `mayChange` | what pages may see and change, and where it comes from, see below. Can be left out |

Restart the server after a change. `pnpm start <file>` reads the settings from another file.

## Without a device

Open http://127.0.0.1:4180/pretend on the computer that runs the server. It works like a real screen: the mouse is a finger, with Shift it is two, and on a touch screen every finger counts. The left and right arrow keys and Escape are the buttons. Other computers cannot open it.

## Screens that fetch a picture

For the models `trmnl` and `kindle-paperwhite-3`, a screen can also have:

| Setting | What it is |
|---|---|
| `every` | minutes between two pictures, 15 unless you say otherwise |
| `turn` | `90`, `180` or `270` turns the picture clockwise, for a screen that hangs upright or upside down. The page gets the turned size |
| `mac` | the address of a TRMNL device, like `94:A9:90:00:00:01`. The device gets its key by itself |

- **TRMNL**: enter `http://<this computer>:4180` as the server when you connect the device to Wi-Fi. The log tells you its `mac`. The device gets the key until it has used it. To set it up again, restart the server first.
- **Anything that shows an address**: open `http://<this computer>:4180/screens/<id>/picture.png?key=<key>`. A browser gets a new picture by itself.

While the page loads there is no picture, only the answer 503. The key of such a screen travels over your network unencrypted, so it opens nothing but this picture.

## See what is on a screen

On the computer that runs the server, with the `id` of a screen (the pretend screen is `pretend`):

| Address | What it is |
|---|---|
| http://127.0.0.1:4180/screens/kitchen/page.png | the page now |
| http://127.0.0.1:4180/screens/kitchen/sent.png | what the server believes the screen shows |
| http://127.0.0.1:4180/screens/kitchen/chip.png | read back from the display chip. The log and the header `x-different-pixels` say in how many pixels it differs from `sent.png`. The screen gets nothing new while this runs |

`POST /screens/kitchen/touch` acts as if someone touched the screen. It takes a list like `[{"fingers": [{"id": 0, "x": 300, "y": 200, "size": 20}], "ms": 0}, {"fingers": [], "ms": 50}]`: all fingers that are on the screen at that moment, and in `ms` the pause before it. `pnpm look kitchen 5` taps through the prototype for five minutes and compares the three pictures after each rest.

## Pages

- A page gets as many pixels as the model of its screen has: 1872 x 1404 on the reTerminal E1003. Everything at least half as bright as white becomes white, the rest black. On a model with more shades each pixel gets the nearest one.
- One finger arrives as a mouse, once it is clear what it does. A quick tap is down and up at once, after 120 ms the page sees it pressed, and after 3 mm it is a drag, which never clicks. Dragging does not scroll.
- Two or three fingers never click. When their direction is sure, `window` gets an event `gesture` with in `detail`: `direction` (`left`, `right`, `up`, `down`), `edge` (`left`, `right`, `top`, `bottom` when they came from there, else null) and `fingers`. An event `fingers` with `detail.phase` `start` or `end` tells when they are on the screen. Four or more are a palm and do nothing.
- The buttons arrive as ArrowLeft, ArrowRight and Escape.
- A page cannot leave its address, open windows, ask for permissions or save files. What it stores is gone after a restart of the server.
- When a page crashes or does not load, the screen keeps the last picture and the server tries again, after 1 second first and later every minute.

## Things

Pages can show and change things from one or more connections. They only know the short names in `things`:

```json
"connections": {
  "house": { "kind": "home-assistant", "access": "home.json" },
  "outside": { "kind": "open-meteo", "latitude": 52.52, "longitude": 13.41 },
  "kitchen": { "kind": "norish", "access": "norish.json" }
},
"things": {
  "kitchen.counter": { "from": "house", "id": "light.example_counter", "can": ["switch", "dim"] },
  "weather": { "from": "outside", "id": "weather" },
  "shopping": { "from": "kitchen", "id": "groceries", "can": ["tick"] },
  "dinners": { "from": "kitchen", "id": "meals", "can": ["recipe"] }
},
"mayChange": false
```

- **`home-assistant`**: put `{ "url": "http://homeassistant.local:8123", "token": "..." }` in a file outside git and name it in `access`. `pnpm home <that file>` lists what is in the home. It only looks.
- **`open-meteo`**: weather without a key, for the place that you give. Its only `id` is `weather`.
- **`norish`**: put `{ "url": "https://norish.example.com", "key": "..." }` in a file outside git and name it in `access`. Make the key in Norish, in the account settings under API keys. The `id`s are `groceries` and `meals`, the planned meals of today and the six days after it. Groceries are at most 15 seconds old while a page listens, meals 5 minutes.

Add `"home": true` to each screen whose page may use the things. For the pretend screen, write `"pretend": { "url": "...", "home": true }`.

Nothing outside the list reaches a page, and the server refuses everything else it asks. Pages can see lights, covers, climate, media players, sensors, weather, calendars, lists and meals, and change only lights and lists. Nothing at all changes until `mayChange` is `true`. Locks, alarms, scenes, scripts, cameras and people cannot be in the list, and a garage door is never shown.

In the page:

```js
const stop = home.listen(({ things }) => draw(things['kitchen.counter'])) // { kind: 'light', label, can, isThere, oldSince, isOn, level }
await home.act('kitchen.counter', 'dim', 40) // or 'switch', true
await home.act('shopping', 'tick', { item: item.id, done: true })
const recipe = await home.ask('dinners', 'recipe', meal.recipe) // { title, ingredients, steps, minutes, picture }
img.src = await home.picture('dinners', recipe.picture)
```

`listen` calls at once and at every change. When a connection is away, the last data stays, and `oldSince` of each of its things says when it was last right. It is null while a thing is right. A thing that never arrived is not in `things`. `can` has what the page may do with it now. `src/things/kinds.ts` has the fields, units and words of every kind.

`act` ends when the thing has done it, and fails with the reason when it did not. Each thing gets at most 5 changes a second, one by one. Of `dim` only the newest value goes out, so do not wait for one before you send the next. `home.version` is 1.

`ask` is for what is too much to follow, and needs its name in `can`, like a change. `picture` only takes a `picture` that this page got from the same thing, in what it hears or in an answer. It gives the whole picture as text for an `img`, at most 5 MB, so keep it instead of asking again.

## Test

`pnpm test` checks the parts, then runs everything in Electron with a pretend screen. It uses ports 4188 and 4189.

`src/areas.ts` decides what to send: pure functions, start reading there.
