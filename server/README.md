# Screen server

Keeps one web page open per screen and sends only what changes, in black and white. Touches and buttons on the screen go back to the page. Screens that wake now and then fetch a picture instead.

## Start

```sh
pnpm install
pnpm start
```

The first start makes a `screens.json` without screens; `screens.example.json` shows how one looks. It is not in git, because it holds the keys. To run it on a computer that is always on, see [`../docker`](../docker/README.md).

| Setting | What it is |
|---|---|
| `form` | how all files next to the settings are written. Only Aplat changes it, see Updates |
| `asksForVersions` | `false` when Aplat should not look for a newer one, see Updates |
| `port` | where the screens connect: `ws://<this computer>:<port>/screen` |
| `screens` | one entry per screen: `id`, `name`, `key`, and `dashboard`, `dashboards` or `url` for what it shows, see Several dashboards. With a `url` too it shows the dashboard. Make a key with `openssl rand -hex 32`; the screen needs the same one. `model` is `reterminal-e1003` unless you say otherwise; `../packages/eink-devices/devices.ts` has the list, with the parts of each and what can be set for them. `other` is any screen with a browser, with its `size`: `{ "width": 1200, "height": 824, "inches": 9.7, "shades": 16 }`. `"dashboard": null` is a screen with nothing on it yet |
| `turn` of a screen | `90`, `180` or `270` turns the page clockwise, for a screen that hangs upright or upside down. The page gets the turned size. What a reTerminal writes by itself, like that the battery is empty, does not turn yet |
| `touch` of a screen | `false` when nobody should press things on it. Pages then leave out their buttons |
| `installer` | the address of the page that puts Aplat on a screen over USB, when that is elsewhere. Without it a release opens https://aplat.elsmr.dev/. One that you built gives out what `pnpm build` made in `../installer`, which works only in a browser on the same computer |
| `deepClean` of a screen | when the whole page goes to black and white once a day, against traces, like `"03:00"`, which is usual. `false` is never. It waits up to two hours until nobody touched the screen for ten minutes |
| `buttons` of a screen | what its buttons do, like `{ "left": { "does": "scene", "from": "house", "id": "scene.film", "name": "Film" }, "green": { "does": "dashboard", "id": "food" } }`. Others are `previous`, `next`, `clean` and `nothing`. `from` is one of the `connections`. What is not in it is as usual: left and right turn, green cleans. Without the server it is always as usual |
| `click` of a screen | what a tap sounds like, `1` to `6`, or `0` for nothing, which is usual. `cd firmware && ./run click` plays them. See Sounds |
| `tooWarm` of a screen | by how many °C it warms its own thermometer, like `1.5`. Compare it with another one after some hours of use, see [docs/09](../docs/09-driver-on-the-device.md). The humidity is corrected with it. Nobody knows the right number, so leave it out until you compared: then the values are called those of the device. `0` means compared, and right |
| `pretend` | the page for the pretend screen. Leave it out to switch it off. For another model, write `{ "url": "...", "model": "trmnl" }` |
| `dashboards` | which thing each dashboard gets for what it needs, see Dashboards. Can be left out |
| `links` | which connection a dashboard takes for an app, like `{ "home": { "ha": "cabin", "spotify": null } }`. `null` is none. What is not in it is the first connection of that app |
| `connections`, `things`, `mayChange` | what pages may see and change, and where it comes from, see below. Can be left out |
| `messages` | who may send messages to the screens, see Messages. Nobody when you leave it out |
| `sensors` | which connections to Home Assistant hear what the screens measure, like `["house"]`. None when you leave it out, see Sensors |

The app is where you add screens, choose what they show and connect your data. Run `pnpm install`, then `pnpm build` in `../app` and in `../installer`, then open http://127.0.0.1:4180 on this computer, or see From another computer.

Restart the server after you change the file yourself. The commands below need no restart. `pnpm start <file>` reads the settings from another file.

## Updates

`"form"` in `screens.json` is one number for the settings and for every `screens.json.*` beside it. Without it they have the first form. When a newer Aplat writes them in another way, it goes through all forms in between, so nobody has to install every version. The files from before stay in `before-<form>` beside the settings, with the keys in them, and only the newest of those folders. The new number is written last: when the power goes in between, it begins again from the old files.

An older Aplat that finds a higher number changes nothing, connects no screen, and shows one page: update Aplat. To stay with the older one there are two ways:

- When there is a folder `before-<form>` with the number of the older one: stop Aplat, copy the files in it over those beside it, and start the older one. What you set since the update is gone, the dashboards stay. One of form 1 cannot show a dashboard that has a `package.json`; the versions of it from before are still in its git. When you update again later, a dashboard from someone else that you installed in between waits for a yes, because its mark is gone: its versions say where it came from.
- Without that folder: start the older one with an empty folder, press Start, and put back a copy that you saved before the update. A copy from after it is refused.

To change a form, add one function to `STEPS` in `src/form.ts`. That is only needed when Aplat would read an old file wrongly. A new field that may be missing needs nothing.

When it has a version, Aplat looks for a newer one while somebody has the app open, at most once a day and once after each start. It asks `github.com/elsmr/aplat/releases/latest` where that leads and reads nothing else. No version, name or number of this home goes along, but GitHub sees its internet address. Before somebody owns this Aplat it does not ask at all, and `"asksForVersions": false`, or the switch at `/aplat`, stops it. It never updates itself.

## A copy of everything

The app saves and puts back a copy at `/aplat`, for who is in and never for an agent. It is one file: a line of JSON with all files next to the settings, keys in them, and after that all dashboards with their versions as a git bundle. The model for speech, pictures of apps, signed firmware and the folder `shared` are not in it.

| Command | What it does |
|---|---|
| `GET /api/copy` | the copy |
| `POST /api/copy` | takes one. It is read completely before it counts, and a dashboard in it that is broken comes along and is named. It keeps the port of this Aplat, and the browser that brought it may still come in |

A copy takes its place at the next start, before anything is opened. In a container Aplat ends for that, and Docker starts it again. Elsewhere start it again yourself. What was there goes to `before-copy` beside the settings, with the keys in it, and only the newest of those stays. When the power goes in between, the next start does the rest.

## Without a device

Open http://127.0.0.1:4180/pretend on the computer that runs the server. It works like a real screen: the mouse is a finger, with Shift it is two and with Alt three, and on a touch screen every finger counts. The left and right arrow keys and Escape are the buttons. It looks and takes as long as the real one, see [emulator](../emulator/README.md). `/pretend?monitor=254` shows it in its true size on a monitor with 254 pixels per inch, `/pretend?fast` does not wait for the ink. Other computers cannot open it.

## Screens that fetch a picture

For the models `trmnl` and `kindle-paperwhite-3`, a screen can also have:

| Setting | What it is |
|---|---|
| `every` | minutes between two pictures, 15 unless you say otherwise |
| `mac` | the address of a TRMNL device, like `94:A9:90:00:00:01`. The device gets its key by itself |

- **TRMNL**: enter `http://<this computer>:4180` as the server when you connect the device to Wi-Fi. The page of its screen in the app then asks if it is yours, and the log tells you its `mac`. It gets the key until a device has used it, also after a restart: the server remembers that in `screens.json.used-keys`. To set it up again on purpose, for example after a reset of the device, give its screen a new `key` in the settings and restart the server.
- **Anything that shows an address**: open `http://<this computer>:4180/screens/<id>/picture.png?key=<key>`. A browser gets a new picture by itself. With `"touch": true` it gets a small page instead, and a press on that reaches the dashboard. The key opens only this screen.

While the page loads there is no picture, only the answer 503. The key of such a screen travels over your network unencrypted, so it opens nothing but this picture.

## When something does not work

The app has "Report a problem" in its settings. It opens a new issue at GitHub that is filled in, and the person sends it there: Aplat itself sends nothing. `GET /api/report` gives what goes in: `about` has versions, models of screens, kinds of connections and how they are, and no name of the home. `log` is the last 200 lines, that the server keeps in memory, so none from before it started.

The log goes along only when the person ticks it, as it is, with names and addresses of the home in it. No key gets into it, whoever says it: each line is compared with the keys of all apps and screens first (`src/lately.ts`). The code for a new browser is in the log of the server and not in the report.

## See what is on a screen

On the computer that runs the server, with the `id` of a screen (the pretend screen is `pretend`):

| Address | What it is |
|---|---|
| http://127.0.0.1:4180/screens/kitchen/page.png | the page now |
| http://127.0.0.1:4180/screens/kitchen/sent.png | what the server believes the screen shows |
| http://127.0.0.1:4180/screens/kitchen/chip.png | read back from the display chip. The log and the header `x-different-pixels` say in how many pixels it differs from `sent.png`. The screen gets nothing new while this runs |

`POST /screens/kitchen/touch` acts as if someone touched the screen. It takes a list like `[{"fingers": [{"id": 0, "x": 300, "y": 200, "size": 20}], "ms": 0}, {"fingers": [], "ms": 50}]`: all fingers that are on the screen at that moment, and in `ms` the pause before it. `pnpm look kitchen 5` taps through Home for five minutes and compares the three pictures after each rest.

`POST /screens/kitchen/flash` cleans the whole page now, like at night. With the text `left` only the left half, to see whether it makes a difference.

## From another computer

Open `http://<this computer>:4180` there. **The first browser that opens a new Aplat gets it with one click**, and every later one needs a code. New is an Aplat that made its settings itself, with `"isNew": true` in them. That goes away with the first browser, with any change, and when somebody uses it on its own computer, and does not come back by itself: not after a restart, an update, or when all browsers are removed. The log says which browser it was. It is only offered to who comes from home, by a number of home or a name without an end that one can buy, and not through a proxy.

For any other browser ask for a code. It is in the log and for a minute on the screens that are always on, works once and for ten minutes. Then this browser has a cookie and may do all that you may. A browser on the computer of the server needs no code, except behind a proxy.

| Command | What it does |
|---|---|
| `GET /api/devices` | who came in: `id`, `name`, `kind` (`browser` or `agent`), `since`, and `isThis` for the browser that asks |
| `POST /api/devices` | `{ "name": "Claude Code" }` makes a `key` for an agent, which is shown only this once. It opens nothing but `/mcp` |
| `DELETE /api/devices/<id>` | lets it in no more |

`screens.json.devices` keeps only hashes of the keys. The keys themselves travel over your network unencrypted, and another server on the same computer also gets the cookie of a browser that opens both. So do not put Aplat on the internet.

## Pages

- A page gets as many pixels as the model of its screen has: 1872 x 1404 on the reTerminal E1003. Everything at least half as bright as white becomes white, the rest black. On a model with more shades each pixel gets the nearest one.
- One finger arrives as a mouse, once it is clear what it does. A quick tap is down and up at once, after 300 ms the page sees it pressed, and after 3 mm it is a drag, which never clicks. Unless something there is longer than its place: an element with `overflow: auto` turns to its next rows, or goes with the finger, and then the page has no mouse at all (`../packages/aplat-kit/scroll.cjs`).
- What has `data-hold` hears `hold` when a finger stays on it, or at once with a tap of two fingers, and every `<input>` that someone taps gets a keyboard, also on a page at a `url`: see [`../skills/e-ink-pages/SKILL.md`](../skills/e-ink-pages/SKILL.md). The server puts both into the page (`../packages/aplat-kit/hold.cjs`, `../packages/aplat-kit/keyboard.cjs`). While there is a keyboard, each finger on it is a tap of its own, where it landed, and none of that is in the log. Three at once are a gesture there too.
- **Speaking instead of typing:** the keyboard has a key for it once the model is there: `node src/voice/files.ts <your screens.json>` fetches it, 402 MB. On the pretend screen it takes the microphone of the browser. See [`../docs/12-voice.md`](../docs/12-voice.md).
- Two or three fingers never click. When their direction is sure, `window` gets an event `gesture` with in `detail`: `direction` (`left`, `right`, `up`, `down`), `edge` (`left`, `right`, `top`, `bottom` when they came from there, else null) and `fingers`. An event `fingers` with `detail.phase` `start` or `end` tells when they are on the screen. Four or more are a palm and do nothing.
- **Three fingers up** take the screen to the first page of its first dashboard. The keyboard and a message that covers the page go away with it. A page that says `preventDefault` to that `gesture` keeps it for itself. Without the server the screen goes to the first page that it keeps.
- A trial: with `"pinch": true` at a screen, three or more fingers that come together go Home too. Every hand of three or more then writes a line in the log that begins with `Pinch:`, with the numbers of fingers, how far they were from their middle, and their sizes. `POST /api/screens/<id>` with `{ "pinch": true }` or `null` changes it at once. How it does on the glass is not known yet.
- The buttons that turn, usually left and right, arrive as ArrowLeft and ArrowRight. The green one is not for pages: it closes the message that covers the screen, or else cleans the whole screen against traces, unless someone chose something else for it (`buttons` of a screen).
- A dashboard, and a page with `"home": true`, can show what its screen runs on: `home.battery.listen(({ power, percent }) => ...)`. `power` is `battery`, `charging`, `full`, `usb` (a battery that does not charge) or `none` (USB without a battery). `percent` goes in steps of 5 and is null with `none`. It calls once that is known, and at every change.
- In the same way, `home.air.listen(({ celsius, humidity, isRoom }) => ...)` gives what the thermometer in the screen measures: °C with one digit, humidity in whole percent. **While `isRoom` is false this is the air in the case, so a page must not call it that of the room.** It is true once the screen has a `tooWarm`, which then is taken off. The screen measures every minute and tells what changed.
- `charger` in `/api/screens` is what a screen last told its charger: `limit` in volts, whether that was `written`, was there already (`right`) or was not taken (`off`, then it does not charge), and its registers before and after, in hex.
- A dashboard can say how things are, as a phone does in its corner: `aplat.status.listen(({ since, wifi, apps }) => ...)`. `since` is when the screen connected, `wifi` is `{ bars, name }` with 1 to 4 bars and the name when the screen tells it, or null, and `apps` are those that this dashboard uses: `[{ name, isAway, awaySince, things }]`, with the names of their things on this page. `aplat.clean()` lets the whole screen flash once, against traces, at most every ten seconds.
- A page cannot leave its address, open windows, ask for permissions or save files. What it stores is gone after a restart of the server, except with `aplat.keep`.
- A dashboard can keep something small: `await aplat.keep('tiles', ['lamp', 'air'])` ends when it is on the disk (`screens.json.pockets`) and fails with the reason, `await aplat.kept('tiles')` gives it back, or null when there is nothing. `aplat.keep('tiles', null)` forgets it. Anything that can be JSON, at most 20,000 letters for a dashboard on a screen. It is written at most once a second, the newest counts.
- What is kept is only for this dashboard on this screen, also when it is from someone else. It is not of a version: after going back, or deleted and put back, the dashboard still has it, so a page must cope with what another version of it kept. It goes when the screen is deleted. A page to try (every preview, and what an agent looks at) begins with nothing, one that is drawn for when the screen is alone begins with what is there, and neither changes the real one.
- A dashboard can look back at its own screen: `await aplat.history()` gives `{ since, battery, away, wifi }` of at most 30 days, the oldest first, with moments as ISO text. `battery` is `[{ at, percent, power }]`, one for each change, which holds until the next. `away` is `[{ from, to, isServer }]`: when the screen was away from the server for a minute or more, `to` is null while it lasts, and with `isServer` it was the server that was off or asleep, so that is no fault of the screen. `wifi` is `[{ at, bars }]`, about one an hour. `since` is from when on anything is known, and a page that is on no screen gets null there and empty lists. No right is needed for it. The server writes it to `screens.json.history`, within a minute after a change, and it goes when the screen is deleted. The health of the battery is not in it, because nothing in the screen measures that. One that only fetches pictures is never `away`.
- When a screen gets another dashboard, the old picture stays until the new page has drawn its first things. After a save the old page itself goes on until then.
- **A new version that does not work never takes the place of one that does.** It does not work when it has an error that nobody caught before it is shown (about a second), or when it is still empty (one colour) after ten seconds. Then the last version that drew something stays, also after a restart of the server, with "The new version does not work" at the top of a large screen. `troubles` of the screen and `trouble` of the dashboard say what is wrong with file and line, and so does the log. The new version is tried again as soon as a file changes, also by hand, and every five minutes.
- An empty page that waits for an app or a thing is not broken: the old page stays until it draws. An error later on is only in the log, unless it leaves the page empty: then the last picture stays and the page opens again. When there is no older version, one with an error is shown all the same if it draws something.
- When a page crashes or does not load, the screen keeps the last picture and the server tries again, after 1 second first and later every minute.

## Dashboards

A dashboard is a folder in `dashboards/`, next to the settings. The server makes that folder and keeps it in git: every save is a commit. The commit comes first and the folder follows, so a save is there as a whole or not at all, also when the power goes: then the folder follows at the next start. What you changed by hand meanwhile stays, as a change of yours. A dashboard is a package: an `index.html`, any other files, and a `package.json` with an `aplat` in it, see [docs/15](../docs/15-packages.md). One from before has a `dashboard.json`, that `fromOld` in `../packages/aplat-dashboard/dashboard.ts` turns into the same each time it is read; nothing else knows that form. `things` is what it needs of the home, in its own words:

```json
{ "name": "Kitchen", "needs": { "lamp": { "kind": "light", "can": ["dim"] } } }
```

You choose which of the `things` below it gets for that, with the commands under Things or in the settings:

```json
"dashboards": { "kitchen": { "lamp": { "thing": "kitchen.counter", "can": ["dim"] } } }
```

It never gets more than it asks for, than you give it here, or than the thing has in `can`. So a dashboard that later asks for more has to wait for you. A need with `"optional": true` is no problem while it is not connected. What else is not connected is in the log and in the list of dashboards, and the page does not see it. `"home"` of a screen is only for a `url`.

A need can have an `ask`, a few words that tell a person what it is, like `"ask": "The scene for watching TV"`. The app lets a person choose a thing for each need, those with `optional` under "It can show more".

With `"many": true` a need is everything of its kind that the connections have, so nobody has to connect or list anything:

```json
{ "name": "Lamps", "needs": { "lights": { "kind": "light", "can": ["dim"], "many": true } } }
```

- The page gets each under a name like `lights/house/light.counter`: the need, the connection and the `id` there. What it also has under a name of its own is not given twice. `area` and `floor` say where it is.
- It is for lights, covers, climate, fans, media, weather, calendars, lists and meals. Never for scenes, because one can have a lock in it, or for sensors. What Home Assistant hides, or only uses to set up a device, stays out.
- It is followed only while a page that wants it is open, and nothing of it is asked when nobody looks. The server looks for new things when the connection comes back, when it changes, and every hour. Nothing of it is written in the settings.
- Our own dashboards get it at once. One from someone else waits for a yes that says how many things it is now, see Share a dashboard.

The messages of its screen are a right too. A dashboard asks for them with `"messages": ["read", "seen"]` next to its `needs`: to read and open them, and to close them. What you allow is in `messages`, see there.

Each dashboard has its own address, like `http://kitchen.localhost:4180/`, only on this computer. That is the newest version. `http://hall.kitchen.localhost:4180/` is what the screen `hall` shows. It can load only its own files, so it cannot send away what it sees. Files from elsewhere, links to other folders and service workers do not work.

These commands work on the computer that runs the server, and in a browser that came in with a code. They answer with JSON, and with `{ "problem": "..." }` when something is wrong:

| Command | What it does |
|---|---|
| `GET /api/screens` | all screens: `id`, `name`, `model`, `dashboard` (the one on it now), `dashboards`, `turns`, `isOnline`, `since` (when it connected), `lastSeen`, `lastStatus`, `troubles` (what is wrong with its dashboards, by their `id`, see Pages), `firmware` (the version that runs), `update` (see New versions), `volts`, `battery` with `power` and `percent` as pages get it, see Pages, `air` with `celsius`, `humidity` and `isRoom`, `buttons` (what each does), `click` and `tooWarm`. `volts`, `battery` and `air` are `null` while nothing is known |
| `POST /api/screens` | a new one: `{ "name": "Hall", "model": "trmnl" }`, and `turn`, `size`, `mac` or a `key` of 64 hex digits. It is there at once, with nothing on it |
| `DELETE /api/screens/<id>` | takes it out of the settings. Its dashboards stay |
| `POST /api/screens/<id>/invite` | a short `path`, like `/k7m2qp`, that leads a browser to the picture of this screen. It works for ten minutes after the last time that someone asked for it here |
| `POST /api/screens/<id>/installer` | what the installer has to know about a new reTerminal, with its key |
| `GET /api/reach?from=<the address in the browser>` | `address`, where a screen reaches this server, or null when nobody knows, and `isProven` when the server found itself there. With `address=<what someone typed>` it checks that one, and says why when no screen can ever use it |
| `GET /api/near` | `strangers`, TRMNL devices that ask to come in, and `firmware`, the newest version that a screen can get |
| `POST /api/screens/<id>` | any of `{ "name": "Hall", "dashboard": "kitchen", "dashboards": ["home", "kitchen"], "turns": { "every": 10 } }`. `dashboard` shows it now, and adds it at the end when the screen does not have it. `dashboards` is the whole new list: to add, take off and move. `"dashboard": null` goes back to the `url` in the settings, or to nothing, `"turns": null` stops turning by itself. Also `click`, `tooWarm`, `keyboard` and `buttons`, which work at once. Buttons that you do not name stay as they are |
| `GET /api/scenes` | what a button can start: for each connection with scenes a list of `id` and `name`, or `null` while it is away. One that has a lock or an alarm in it, also in a group, is not there, and never starts. Some scenes, like those of Hue, do not say what is in them |
| `POST /api/screens/<id>/update` | gives this screen the new version, see New versions |
| `GET /api/dashboards` | all dashboards: `id`, `name`, `about`, `uses`, `optional`, `version`, `needs` with the `problem` of each and what is chosen for it in `now`, `messages` with what it asks for in `can` and its `problem`, `problem` when it cannot be shown, `trouble` when a screen shows it and it does not work, and `wantsMore` when it is from someone else and waits for another yes |
| `POST /api/dashboards/<id>` | saves: `{ "version": "<the one you started from>", "files": { "index.html": "...", "logo.png": { "base64": "..." }, "old.js": null } }`. `null` deletes a file, what you leave out stays. `version` is `null` for a new dashboard. Answers 409 when someone else saved in between |
| `GET /api/dashboards/<id>/versions` | all versions, the newest first |
| `POST /api/dashboards/<id>/back` | `{ "version": "<the newest>", "to": "<an older one>" }` saves the old one again as a new version. With `"keep": true`, here and when saving, screens go on with what they have until someone shows them the newest |
| `DELETE /api/dashboards/<id>` | takes it off its screens and out of sight. Its versions stay, and so does its name: `GET /api/deleted` lists those, and `POST /api/dashboards/<id>/put-back` brings one back, also to its place on each screen for which nobody chose something else since |
| `GET /api/examples`, `POST /api/dashboards` | Home and the examples, and `{ "example": "month" }` to start a dashboard from one. One that can change all things of a kind, like Home, sets `mayChange` to `true`, unless it is in the settings already |
| `GET /api/dashboards/<id>/choices` | what there is to choose for it, what is chosen, and what the apps have for it |
| `GET /drawings/<id>.png` | a picture of the newest version, of an older one (`<version>.<id>`) or of an example (`_example.<id>`), with `?width=800&height=480&dpi=124&shades=2&touch=0&live=0`. Each version is drawn once for each kind of screen, and is then in the folder `screens.json.pictures`. They go when the home gets another app or thing, and those of older versions with the next one |
| `POST /api/previews` | opens one to try: `{ "dashboard": "month", "version": "...", "way": "look" }` and the size as above. `GET /previews/<its id>.png?after=0` waits for the next picture and gives its number in `x-number`, `POST /api/previews/<its id>` with `{ "phase": "down", "x": 10, "y": 10 }` is a finger. It closes when nobody looks |
| `GET /api/work` | what agents do now, step by step, for the page where one builds |

What you change in the folder yourself is kept as a version of its own at the next save, when the versions are listed or when a screen opens it. A screen opens it after a save, when you choose the dashboard for it again after a problem, and by itself only while the version before does not work.

### Several dashboards

```json
{ "id": "kitchen", "dashboards": ["home", "week", "cook"], "turns": { "every": 10 } }
```

- The left and right button, unless they do something else, and a swipe of two fingers go to the next one, and at the end to the first again. Dots at the bottom show where you are. A page with pages of its own says so with `aplat.pages`, see `../skills/e-ink-pages/SKILL.md`: those turn first.
- `turns` can be left out. `{ "every": 10 }` goes on after ten minutes, with `"unit": "hours"` or `"days"` after hours or days. Minutes and hours rest from 23:00 to 06:00, days change at midnight.
- `{ "plans": [{ "on": ["mon", "tue"], "blocks": [{ "at": "17:00", "dashboard": "cook" }, { "at": "20:00", "dashboard": "home" }] }], "other": "week" }` shows each from its time on, on these days. Each day is in one plan at most. `other` is on from midnight on days without a plan; with `null` nothing changes then.
- Nothing turns within ten minutes after a touch, and a message stays on top. Who turns by hand after `17:00` keeps that until `20:00`. A restart does not start the count again.
- A screen that fetches pictures turns when it fetches, so one that comes every 15 minutes and has `"every": 15` gets the next one each time. It has no dots.
- `dashboard` says which one it starts with. The server writes it when someone chooses one, not when someone turns.
- The one that is shown and those next to it are open, so at most three. The others open when they come next to it.

## When the server is away

A screen with firmware from 27 December 2026 or later goes on alone. An older one, and the pretend screen, keep the last page and do nothing.

- It keeps up to three pages in its flash, also without power: the first of each dashboard, beginning with the one that is on it, and more of them while there is room. `"alone": ["", "?page=week"]` in its `package.json` names their addresses in the dashboard; without it that is only the start. The server draws them unseen every ten minutes and after every change of the dashboard, and sends only those that are different, while nothing else goes on at the screen. In them `home.act` and `aplat.call` change nothing. When one of them has an error or is empty, the screen keeps those that it has.
- When someone touches a button, a link or a slider, the screen says there for eight seconds that it did nothing, and that there is no Wi-Fi or no connection to Aplat. `data-fails="Cooking did not start"` gives the words, else they are made of its name: "Cooking did not work". The name ends before its first number, because that can be a countdown, and a screen stores all of this again when a word changes. So leave a number that changes out of `data-fails` too. At most 40 letters, without accents, and 24 of these on a page.
- The left and right button turn these pages, the green one cleans the screen.
- After a minute small signs stand at the top right: "Updated 16:22" and what is missing. On a page that it kept that is when the page was last right. Touched, they say more.
- In a page, `data-live="clock"` on the element with the time (`14:05`), or `data-live="countdown"` with `data-end` (a moment, like `2026-12-27T18:30:00Z`) on whole minutes (`12`) or minutes and seconds (`1:30`), makes it go on. What has `data-until` is wiped at that moment. At most six of these on a page. Its digits are all as wide as each other and without kerning, because the screen puts each in a fixed place. `clock`, `countdown` and `until` of the kit do this.
- It shows no clock when it is not sure of the time: after the battery and USB were both away, until the server is back.
- When the server is back, the screen says what is on its glass, and gets only what differs. There is a flash only after a start without a page.

Below 20% of the battery every page gets the sign of it at the top right, except one that listens to `aplat.status` and shows it itself. At 3.3 V the screen draws an empty battery there, takes the voltage off the panel and sleeps, until a button is pressed or there is USB power. It looks for that every 10 seconds for ten minutes, every 30 seconds for three hours, and then every five minutes.

`src/alone/` packs the pages, `../protocol/src/alone/` decides what the screen does with them.

## Let an agent build a page

The server speaks MCP at `http://127.0.0.1:4180/mcp`. For Claude Code: `claude mcp add --transport http aplat http://127.0.0.1:4180/mcp`. On another computer use the address of the server and a key of its own, see From another computer: `--header "Authorization: Bearer <key>"`. Then ask for what you want to see, like "a quiet clock that says big when the washing is done".

- The agent sees your screens and connections, writes dashboards, and looks at pictures of them, also in the size of a screen that you do not have. `src/mcp/start.md` is what it reads first, with `../skills/aplat-dashboard/files.md`. Then it gets the rules, blocks and examples of `../kit`, so that its pages look like they belong together.
- **A screen changes only with `screen_show`.** Until then it keeps the version that it has, also after a restart. Choosing the dashboard for a screen with a command shows the newest version too. Both only on that screen: others that have the same dashboard keep theirs. Saving with a command shows the newest on all of them.
- Every write is a version. In `GET /api/dashboards/<id>/versions`, `asked` is what someone asked for and `by` is the name that the agent gives itself. Both are `null` for what a person saved.
- The app shows an agent at work until it uses `screen_show` or `dashboard_done`, or until it did nothing for two minutes.
- While an agent looks or tries, nothing in your home changes, see Try a dashboard.

**For agents that cannot send a key** this needs a sign-in, which is not there yet. The server has to be reached with https at a fixed name, because tokens may not travel in the open. `/mcp` answers 401 and names a page that says who gives out the keys (`/.well-known/oauth-protected-resource`). That is a small sign-in service of its own, in this server or next to it, with OAuth 2.1 and PKCE: the agent opens it in your browser, you say yes once in the manager, and the agent gets a token only for this server, that ends by itself and that you can take back per agent. Agents say who they are with the address of a page about them (Client ID Metadata Documents), older ones by registering. The check of `Host` then also allows the fixed name.

## New versions of a screen

Screens get their firmware over Wi-Fi, one at a time and only when you say so. The server offers the file `screens.json.firmware` next to the settings, and without that one the version that came with Aplat, `../firmware/aplat.firmware`. The Docker image has it. The installer writes the same one over the cable. `../docs/08-safe-updates.md` says how to make either. The screen checks who signed it, and goes back to the old version by itself when the new one does not work.

`update` of a screen is `null` until you start one, then:

| Field | What it is |
|---|---|
| `version` | the new one: commit and when it was built. A `+` after the commit means with changes that were not committed |
| `step` | `sending`, `starting`, `trial` (it runs, but has to prove itself for a minute), `done` or `failed` |
| `percent` | how much of it the screen has |
| `problem` | why it failed. The old version then still runs, or runs again |

A screen that was installed before this existed needs the cable once. It goes on working until then.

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
- **`calendar`**: see Calendars under Apps. The `id` of each is the name that you gave it, with the appointments of today and the seven days after it.
- **`norish`**: put `{ "url": "https://norish.example.com", "key": "..." }` in a file outside git and name it in `access`. Make the key in Norish, in the account settings under API keys. The `id`s are `groceries` and `meals`, the planned meals of today and the six days after it. See below for how often it is asked.

These commands do the same without a restart, under the same rules as those for dashboards. Only the connection that changed is opened again, and open pages get the new things without loading again.

| Command | What it does |
|---|---|
| `GET /api/connections` | `connections`: `name`, `id` for `uses` in a dashboard, `title`, `kind`, `state`, `awaySince`, `problem`, `fields` without secrets, `things` and the dashboards in `usedBy`. `kinds`: what you can add, each with its `label` and `fields`: `name`, `label`, `help`, `type` (`text`, `number`, `address` or `addresses`), `isSecret` |
| `POST /api/connections/<name>` | adds: `{ "kind": "home-assistant", "fields": { "url": "...", "token": "..." } }`. Without `kind` it changes the one that is there, and what you leave out or empty stays. Another address needs the secret again. It is tried first, for up to 30 seconds, and only saved when it works |
| `DELETE /api/connections/<name>` | removes it with its things and its secret. Answers with the `things` and the dashboards (`usedBy`) that lost something. Those have none of that app then, also when there is another connection of it |
| `GET /api/connections/<name>/things` | what there is to choose from: `id`, `kind`, `label`, `possible` (what can be in `can`), `names`, the short names that it has already, and `isHidden` when the home keeps it out of sight |
| `GET /api/things` | `mayChange`, and `things` with `name`, `label`, `from`, `id`, `kind`, `can`, `possible`, `usedBy` |
| `POST /api/things` | `{ "mayChange": true }` or `false` |
| `POST /api/things/<name>` | chooses: `{ "from": "house", "id": "light.example_counter", "can": ["dim"] }`. With only `can` it changes the one that is there |
| `DELETE /api/things/<name>` | removes it, also from the dashboards. Answers with those in `usedBy` |
| `GET /api/dashboards/<id>/connections` | the apps that it can use: `app`, `name`, `options` (each `connection` of that app, with `title` and `state`), the `connection` that it takes, null for none, and `isChosen` |
| `POST /api/dashboards/<id>/connections` | chooses: `{ "ha": "cabin" }`, or `{ "ha": null }` for none. Then the page gets nothing from that app, and `aplat.call` fails with a reason. What you leave out stays |
| `POST /api/dashboards/<id>/needs` | connects: `{ "lamp": { "thing": "kitchen.counter", "can": ["dim"] }, "sky": null }`. `null` lets go, what you leave out stays |
| `POST /api/dashboards/<id>/messages` | what it may do with the messages of its screen: `{ "can": ["read", "seen"] }`, at most what it asks for. `[]` takes it away |

- `state` is `works`, `away`, `starting`, `signed-out` (see Apps), or `unused` while no thing is chosen from it: then nothing is followed.
- In `GET /api/dashboards`, `suggestion` of a need is the one thing of the same kind with the same words in its name, or `null`. Nothing is connected until you do it.
- A secret goes to a file of its own next to the settings, like `screens.json.house.secret`, that only you can read. No command ever gives it back. A file that you made yourself stays where it is, but is not used any more after a change with a command.

Add `"home": true` to each screen whose `url` may use the things. A dashboard gets what you connect to it, see above. For the pretend screen, write `"pretend": { "url": "...", "home": true }`.

Nothing reaches a page but what is in the list, or of a kind that its dashboard has all of (`many`, see Dashboards), and the server refuses everything else it asks. Pages can see lights, covers, climate, fans, media players, sensors, weather, calendars, scenes, lists and meals. They can change only lights, climate, fans, media players and lists, and start scenes. A scene does all that your home put in it, so look what that is before you choose it. No thing changes until `mayChange` is `true`. Locks, alarms, scripts, cameras and people can be in neither, and a garage door is never shown.

In the page:

```js
const stop = home.listen(({ things }) => draw(things['kitchen.counter'])) // { kind: 'light', label, can, isThere, oldSince, isOn, level, isDimmable, members, others, area, floor }
await home.act('kitchen.counter', 'dim', 40) // or 'switch', true
await home.act('shopping', 'tick', { item: item.id, done: true })
await home.act('living.heating', 'set', 20.5) // or 'mode', 'auto'
const recipe = await home.ask('dinners', 'recipe', meal.recipe) // { title, ingredients, steps, minutes, picture }
img.src = await home.picture('dinners', recipe.picture)
home.fresh('shopping') // someone looks at it now
```

`listen` calls at once and at every change. When a connection is away, the last data stays, and `oldSince` of each of its things says when it was last right. It is null while a thing is right. A thing that never arrived is not in `things`. `can` has what the page may do with it now. `../packages/aplat-kit/things.ts` has the fields, units and words of every kind.

`fresh` is for a source that is only asked now and then, like Norish. Call it when someone opens a page with that thing, or touches the screen after a while. It is asked again at once, or 30 seconds after the last time when that is later, and `listen` tells what is new. For all others it does nothing.

`act` ends when the thing has done it, and fails with the reason when it did not. Each thing gets at most 5 changes a second, one by one. Of `dim`, `set`, `mode` and `volume` only the newest value goes out, so do not wait for one before you send the next. `home.version` is 1.

A light is where Home Assistant says: `area` is a name and `floor` is `{ name, level }`, 0 on the ground floor, both null when nobody filled it in. One with `isDimmable` false is always at 0 or 100. `members` is null for one lamp; for a group it has the names of its lamps on this page, and `others` is how many more there are.

| Kind | What can be in `can` |
|---|---|
| `light` | `switch` with true or false, `dim` with 0 to 100 |
| `climate` | `set` with a temperature in the unit of the home, `mode` with `auto`, `comfort` or `eco` |
| `fan` | `mode` with `auto`, `low`, `medium`, `high` or `away`, `speed` with 0 to 100. `speeds` are those to choose from |
| `media` | `on`, `off`, `play`, `pause`, `next`, `volume_up` and `volume_down` with true, `volume` with 0 to 100 |
| `scene` | `start` with true |
| `list` | `tick` with `{ item, done }` |

`mode` of heating and of a fan is one of these words, or null when it is on something else. `modes` has those that this one knows, by the presets in Home Assistant whose name starts with the word, like "Comfort temperature". `act` ends when Home Assistant took the order. What became of it comes with `listen`, sometimes a few seconds later.

`weather` has `hourly` and `daily`, with `precipitation` in mm. Home Assistant tells by itself when there is a new forecast, Open-Meteo is asked every 15 minutes. How far ahead is up to the source, often 48 hours and 6 days, and the first hours can be over.

`ask` is for what is too much to follow, and needs its name in `can`, like a change. `picture` only takes a `picture` that this page got from the same thing, in what it hears or in an answer. It gives the whole picture as text for an `img`, at most 5 MB, so keep it instead of asking again.

## Apps

Besides things, a dashboard can use the **actions** of apps: any MCP server, any HTTP API, Home Assistant and Norish. It says which ones in its `package.json`, by the id of the app, and can use nothing else:

```json
{ "description": "Says when to start cooking.", "aplat": { "title": "Dinner in time", "connections": { "norish": { "actions": ["get_planned_recipes"], "required": true }, "ha": { "actions": ["states", "call_service"] } } } }
```

The page is whole without an app that is not `required`. Aplat then never calls it missing, and says what more it can show with it.

There is nothing more to allow: the key that you gave says what an app may do. `mayChange` and `can` are only about `things` and do not stop an action, so give a key that may do no more than your screens should.

In the page:

```js
aplat.screen // { name, width, height, dpi, shades, touch }
const stop = aplat.follow('norish', 'get_planned_recipes', { from: '2026-12-26' }, ({ answer, problem, at, isSample }) => draw(answer), { every: 300 })
await aplat.call('ha', 'call_service', { domain: 'light', service: 'turn_on', target: { entity_id: 'light.example' } })
```

- `follow` calls at once, and again when the answer or the problem is another one. It asks at least every `every` seconds: 300 when you leave it out, never less than 5. All pages share one answer. With a `problem`, `answer` is the last right one, from the moment `at`. After a `call` that may change something, everything from that app is asked again. An action that changes something cannot be followed.
- `call` ends when it is done, and fails with the reason in words. Those of one action are done one by one.
- `choices` in its `package.json` is what differs in each home, see `skills/e-ink-pages/SKILL.md`. What someone chose is in `choices.json` next to it, saved like any other file. The page gets it at `choices.json`, with the usual for what nobody chose or what does not fit any more.
- Does an answer of an MCP server name a picture by its address, like `/images/posters/1`? The action `get_picture` with `{ address }` loads it. It takes only what an answer of that app named, from the app itself, and at most 5 MB.
- A picture in an answer is text for the `src` of an `img`. A key never reaches a page, also not when the app repeats it.

| App | Its actions |
|---|---|
| `ha` | `states`, which tells a change at once, `call_service`, `ask_service` for services that only answer, `calendar`, `list_events`, `history`, `energy_history` |
| `calendar` | `list_events`, with the same answer as that of `ha` |
| `norish` | `get_planned_recipes`, `get_recipe`, `search_recipes`, `list_groceries`, `list_stores`, `get_picture`, `set_grocery_done`, `add_grocery`, `plan_recipe`, `unplan_recipe` |
| an MCP server | its tools. One that does not say that it only looks counts as one that may change something |
| an API | `request` with `method`, `path`, `query` and `body`. Only `GET` changes nothing. `path` cannot leave the address that you gave |

**Norish** allows 500 requests an hour for a key, so all pages share what it said, also the pages that a screen keeps:

- Groceries and planned meals are asked every 10 minutes, and at once when a page says with `home.fresh` that someone looks at them, at most every 30 seconds. When someone else changed the groceries and a page shows them, every 30 seconds until nothing changed for 5 minutes. A recipe is kept for a day, or until a list has another version of it, a list of recipes for half an hour, shops for an hour. After a change by a page only what it changed is asked again.
- Pictures are kept on the disk by their path, up to 200 MB, in a folder like `screens.json.kitchen.kept` that only you can read. They are not asked again. The folder goes with the connection.
- Pictures stop at 300 requests in an hour, other reading by pages at 360, our own at 420, so what a person does always has at least 80. A page that follows something then gets the last answer, with the `problem` and its age in `at`. A `call` that only reads fails.

**Energy.** `energy_history` with `period` `hour`, `day` or `month` gives `{ unit: "kWh", rows: [{ start, from, sun, to, used }] }`: from the grid, made by the sun, to the grid, and `used` = from + sun - to. It takes the meters of the energy dashboard in Home Assistant, or those that you name in `meters`.

- Null is not known, so do not draw it as 0. That is when there are no statistics, and when a meter went back or jumped by more than a home can use (100 kWh in an hour, 500 in a day). Days are counted from hours and months from days, so that such a jump does not hide in a long time.
- `used` is not known either when more went to the grid than the sun made, because then a meter missed something, or when there is a battery, which we do not count yet.
- A meter that started in the middle of a month counts from there, and nothing says so.
- Home Assistant has an hour when it is over.

Connect them with these commands, under the same rules as those for dashboards:

| Command | What it does |
|---|---|
| `GET /api/catalog?search=tasks` | the apps that we know, popular ones first: `id`, `name`, `what`, `connect`, `address`, `key` with where to make it, `docs`, how `sure` we are and `why`, and `connection`, its name when it is connected |
| `POST /api/connections` | connects an app of the catalog: `{ "app": "immich", "address": "http://192.168.0.5:2283", "key": "..." }`. Again for another key or address. `"another": true` adds a second one of the same app, and `title` names it. Any other app: `{ "address": "...", "key": "..." }`, then the server finds out if it is an MCP server or an API. `send` says how an app wants its key when that is not `Authorization: Bearer {key}`, like `X-Api-Key: {key}` or `?appid={key}`. It is tried first, and only saved when it works |
| `GET /api/actions` | all apps with `id`, `name`, `isConnected`, `actions` (`name`, `what`, `input` as JSON Schema, `changes`) and `problem` |
| `DELETE /api/connections/<name>` | disconnects it and deletes its key |

The address of an app is kept as secret as its key, because some addresses have a key in them.

**Calendars** of Google, Apple, Outlook, Nextcloud and others come by their secret address (iCalendar, it may start with `webcal://`). It only reads and needs no account. `where` of `calendar` in the catalog says how to find the address:

```
POST /api/connections   { "app": "calendar", "fields": { "calendars": { "Noor": "https://...", "Sam": "webcal://..." } } }
```

- The names say who a calendar is for. The same command again adds one, or replaces the one with that name. `null` instead of the address takes it away. Only the names come back.
- `list_events` with `start` and `end` gives `{ events: [{ title, who, start, end, isAllDay, place }], late: [{ who, problem, since }] }`, all calendars together, in the time zone of this server. `end` of whole days is the day after.
- A calendar is fetched when a page asks, and then not again for 10 minutes, or 1 minute when it did not work. While it does not answer, what it said last stays, and it is in `late`. This is only in memory. How soon Google, Apple or Outlook put a change into the file is up to them.
- A redirect is followed only to https or to the same server. A file can have up to 20 MB.
- `node-ical` reads the files: repeated appointments with exceptions, time zones, also those with the names of Windows. It leaves out extra dates that are written one by one (`RDATE`), which these calendars hardly use.

**Apps that want a sign-in** (OAuth): when an MCP server refuses us without a key, `POST /api/connections` answers `{ "signIn": "https://..." }` and saves nothing yet. Open that address in any browser, within 10 minutes. After you said yes, the app sends the browser to `http://127.0.0.1:<port>/signed-in`, because many apps allow no other address without https. On the computer of the server that connects the app. On any other computer that page does not open, but its address has all that is needed: `POST /api/signed-in` with `{ "signIn": "<the address that you opened>", "address": "<that of the page that did not open>" }`. The app asks for it by itself.

- What someone pastes is only read, never opened. It has to belong to the sign-in that they opened, works once, and is worth nothing without the secret that the server kept (`state` and PKCE).
- The server finds out where to sign in, makes itself known there and gets new tokens by itself, as the MCP specification says. It does not work with an app that only lets in apps that its maker knows.
- When a sign-in is over, the connection has the `state` `signed-out`, pages keep their last answer with a `problem`, and the app is not asked any more. `POST /api/connections` with only `{ "app": "<its id>" }` starts a new one.
- The tokens are in the same file as a key would be. Disconnecting deletes them here. To end them in the app too, take Aplat off its list of connected apps.
- **An app of a stranger cannot send the server around in your home.** Everything about a sign-in is loaded only from the app itself, at the address that you gave, or with https from a public address. An app whose sign-in is on another computer at home does not work for that reason. A device at home that has a public address (IPv6) counts as public.

**Google Calendar** needs no sign-in here: take its secret address, see above. Google has an MCP server of its own, but it only lets in apps that someone registered at Google Cloud, and Aplat has no place to fill that in.

`catalog.json` has the catalog. `src/connections/app/` speaks to the apps, `src/actions/` shares the answers.

## Try a dashboard

While someone makes or tries a dashboard, its connections can be replaced. The page does not notice it.

| Way | Reading | Changing |
|---|---|---|
| `live` | real | real |
| `look` | real, and that of Demo where an app is not connected | pretended |
| `made-up`, Demo | a home that does not exist | happens there, until the page is closed |

- **A real screen is always live**, and nothing can set it otherwise. It never shows made-up data. An agent gets `look`, can choose `made-up`, and never `live`. The page of a dashboard in the app is `live`, with Demo one press beside it, and begins in Demo while an app is missing that it cannot do without.
- **Demo** is in `../packages/aplat-kit/demo/`: one home with lamps, heating, calendars, recipes and what a few more apps would answer. The server puts it into the page itself, before its own scripts, at an address like `_demo-1a2b.month.localhost`. That page has no bridge to the server, so nothing in it can reach an app or a real thing. `aplat dev` uses the same code. Of what someone chose only words count there, for all else it takes something of that home. An app that Demo does not know gets an answer in the form of earlier ones or of its schema, without asking it, else `null`. `state` makes it `empty`, `many`, `long` or `away`.
- **A pretended change is seen until the page is opened again**, where we know what it does: in Home Assistant switching, dimming, covers, locks, players, thermostats, numbers, choices and to-do lists, in Norish ticking and adding groceries, and planning recipes. It ends there. Scenes, scripts, history and all other apps: the call succeeds, and nothing else changes. We do not guess.
- **What would have happened** is in a list: the agent gets it with `dashboard_look` and `connection_try`.

What is remembered of an answer is in `screens.json.tries` next to the settings, that only you can read: the names of its fields, how long lists and texts are, what sort of text it is, numbers and dates rounded to a range, and words like `open` or `in_progress`. Not what was in it. Two things to know: a field called `type`, `status`, `category` or alike keeps its words when they are short and look like code, and when an app uses names of people in small letters as names of fields, they can be taken for that. It is deleted with the connection, and when that gets another address or key.

**What can still happen when it only looks.** A real question is a real question. It counts for limits and for what an app costs, it is in the log of the app, and some apps mark something as read or seen when it is asked for. We believe what an app says: an MCP tool that says `readOnlyHint` and changes something all the same, or an API that changes something on a `GET`, does so. In Demo nothing is asked.

In `look` the things of `window.home` are real, and a change of one is dropped without being seen.

`src/rehearse/` does this: `rehearse.ts` is the wrapper, `shape.ts` learns, `make.ts` makes data. What the changes of an app do is with its connection, in `after.ts`.

## Share a dashboard

A dashboard, a template (a dashboard with choices) and a block (one part, for in another page) are the same: a package. To share one is to put its folder in a public git repository, and to install one is to paste its address, or to give a zip. One repository can have many. An agent does it with `dashboard_share` and `dashboard_install`.

**What goes out** is one zip with the package as it is: `/shared/<name>.zip`. Only kinds of files that a page can have, and never what you chose (`choices.json`) or added (`own/`), the versions, what was asked for, or what you connected. Aplat sends nothing anywhere. When a page has a key, a mail address or the address of a computer in it, Aplat says so and stops nobody. The same for a picture in `photos/`, where the app put yours before there was `own/`, when nobody can say whose it is. `src/share/secrets.ts` looks for that. It does not know names, streets or faces: those you have to see yourself.

**Choices** are in `package.json`, each with what it asks for (`ask`): `of`, a list of words, `files`: `"image"`, `from`, for things that an app knows, or only an `example`, for a text. One with `many` can have a `none`: what the page does while nothing is chosen, like "All of them". `skills/aplat-dashboard/files.md` has examples. What was chosen is in `choices.json`, and `GET /choices.json` in a page fills in the rest.

**What comes in** is from a stranger. Git gets one commit, and of that only the files of the folder, over https and nothing else, without a password and without the settings of git on this computer. It stays packed in a temporary folder: nothing is checked out, so no hook or filter runs, and a link or a submodule is refused. It ends after 60 seconds or 50 MB. A folder has at most 100 files and 10 MB. What no page can have, like a `LICENSE` or tests, is left out and named. An address of somewhere else in its code is refused. A zip has the same rules. `repository.ts` and `zip.ts` in `../packages/aplat-dashboard/` do this. No script of a package runs, and nothing that it depends on is installed. A git server at home with a certificate of its own works when `GIT_SSL_CAINFO` names that certificate.

You see it in Demo, then what it reads and can change in which app, in our words. When it wants all lamps, or all of another kind, the yes says how many that are now, and that what comes later is in it too. It is saved after your yes, and that yes is only for what you saw: when it uses more later, that waits for you at `/shared/<name>`. The tools of an agent have no yes. It is kept in `screens.json.granted`. A part from someone else can do all that the page may that it goes into, so that asks for a yes too, with all of it, and then that page counts as one from others.

**Versions** are the tags of the repository, like `v1.2.0`: one counts for all dashboards in it, and without any it is the newest commit. It stays at the one that you installed. While somebody has the list of dashboards open, Aplat looks at most once a day whether the folder of a dashboard is different in a newer version, and says so in the list. It never installs one by itself, and with `"asksForVersions": false` it does not look. An update keeps what you chose and added, and so does going back. It happens at once when it wants nothing more than before, else it waits for a yes. What the page may do and the page itself change together, also when the save fails or the power goes. Did you change the dashboard yourself, then nothing is overwritten until you say so, and yours stays in the versions. You can go back, or install an older version. Each version that was installed says in git where it came from, so after going back Aplat still knows which one it is.

**What such a page never gets in Home Assistant**, also after a yes: locks and alarms. A scene, script, automation or button only when it was chosen for this page and named in the yes, never because its id stands in the folder. `src/share/guard.ts` has the list of what may: lamps, heating, blinds, music, lists, messages and the like. All else is refused before Home Assistant hears of it. Our own pages have no such limit.

**The mark "from others" stays.** A page that takes over text from one of others gets it too, a picture alone does not count, and waits for a yes of its own. Its versions before that stay ours, so a screen goes on until the new one is shown. Rights are those of a version: one that waits gets nothing, also none of the things and messages that you gave this dashboard, and each before keeps what was said yes to for it. So a version that waits never takes the place of what hangs on a screen, going back to one that had its yes has its rights again, and what you choose counts at once for the page that hangs there. What an agent writes again in its own words, or copies from an older version, is not noticed.

**What a bad one can still do after your yes:**
- All that you said yes to, at any time, also at night and without a touch. A garage door counts as a blind, so it can be opened. And we cannot see it when a lock hangs on something else: a switch that opens a door, an automation of yours that follows a lamp, a speaker that takes orders, or a Home Assistant that you connected as a plain API or MCP server.
- Pass on what it reads through an app that it may change or ask freely: a message from Home Assistant, a `request` to an app on the internet. It cannot reach the internet itself.
- Show something that is not true, like "type your password at ...".
- Talk to your agent in its files, when the agent reads them. That is why the yes is not a tool. But an agent that was talked into it can write the page again in its own words, and that one is yours and needs no yes. Or say yes itself, if it can use a terminal. So let it only take over what you want to have.

**Another app for the same thing.** `connections` names an app. Is that one not there, then that part of the page stays empty, and Aplat says so before the yes. Your agent can rewrite it for the app that you have. Nothing translates by itself, because answers differ too much.

| Command | What it does |
|---|---|
| `POST /api/shared` | `{ "address": "https://github.com/ada/walls" }`, or `{ "zip": "<base64>" }`. Answers with its `id`, `name`, `author`, `release`, `kind`, `choices`, the `words` to show, their `mark`, `from` with the commit, what was `left` out, and in `seen` a picture for each kind of screen. Nothing is saved. With several in it only the `folders`, each with its `name` and `about`: give one as `folder` |
| `GET /api/shared/<id>` | the same again. With the name of a dashboard: what it waits for, with `isNew` false |
| `POST /api/shared/<id>` | the yes, with the `mark` of the words that the person saw, and a `name` like `"our-morning"` for a new one |
| `GET /api/dashboards/<name>/releases` | the versions in its repository, the newest first, and the commit that is here |
| `POST /api/dashboards/<name>/update` | `{ "version": "<newest here>" }`, and `to` with a commit for another than the newest. Answers with the new `version`, with `asks`: the id of what waits for a yes, or with `isChanged` when you changed it: then again with `"isSure": true` |
| `GET /api/share/<name>` | the `file` to download, and in `found` where a key or an address is in it |
| `GET /shared/<name>.zip` | that file |

Private repositories do not work, because they need a key of yours.

## Messages

Home Assistant and other apps can send a message to all screens or to some. You say which:

```json
"messages": {
  "from": ["house"],
  "apps": { "camera": { "key": "<make one with: openssl rand -hex 32>", "answer": "http://192.168.0.5:8080/seen" } },
  "dashboards": { "home": ["read", "seen"] }
}
```

`dashboards` says which of them may `read` the messages of their screen, and close them (`seen`). They only get what they also ask for. A message that covers the screen needs none of this.

- With `level` `now` it covers the whole screen, with its picture. After 60 seconds it becomes a line, like every message with `later`. On a screen that fetches it stays until the next picture has it.
- The page below stays open and hears nothing. A message closes with one of its buttons, with Seen or the cross, or with the green button, and then it is gone on all screens.
- A newer message with the same `tag` from the same sender takes its place. In Home Assistant each phone has its own tags. One that is older than 60 seconds when it arrives covers nothing. After a day it is gone, and all are gone after a restart of the server.
- Each sender can send at most 10 in a minute, and at most 20 are open.

**From Home Assistant**: name its connection in `from`. The server then signs in to it as a phone for each screen, and one for all. That makes a device in Home Assistant for each. The ids that it gets are secrets, in a file like `screens.json.house.messages`. An automation sends to `notify.mobile_app_kitchen_screen` or `notify.mobile_app_all_screens`:

```yaml
- action: notify.mobile_app_all_screens
  continue_on_error: true
  data:
    title: Someone is at the door
    message: Front door
    data: { level: now, tag: door, camera: camera.door, actions: [{ action: SEEN, title: Seen }] }
```

With `sound: bell` in `data` it is heard too, see Sounds. What someone pressed comes back as the event `mobile_app_notification_action` with `action` and `tag`, as from a phone. Without a button of yours, `action` is `SEEN`. The message `clear_notification` with a `tag` removes one that was sent to the same phone. While the server is away, Home Assistant does not keep messages for it.

**From another app**: `POST http://<this computer>:4180/api/messages` with the header `Authorization: Bearer <key>` and

```json
{ "title": "Washing is done", "text": "", "level": "later", "tag": "washing", "screens": ["kitchen"], "at": "2026-12-25T18:00:00Z",
  "picture": "http://192.168.0.5/photo.jpg", "buttons": [{ "id": "again", "title": "Remind me" }] }
```

`"sound": "bell"` or `"timer"` makes it heard too, see Sounds. Only `title` has to be there. The server loads the picture itself, at most 5 MB. It answers with the `id`, or with `{ "problem": "..." }`. When someone closes the message, it posts `{ id, tag, title, button }` to the `answer` in your settings, with `button` null for only seen. The key travels over your network unencrypted.

A dashboard that may read them shows the lines itself:

```js
const stop = home.messages.listen((messages) => draw(messages)) // [{ id, title, text, at, hasMore }], the newest first
home.messages.seen(id)
home.messages.open(id) // shows it over the whole screen, with the picture and buttons when `hasMore`
```

Without the right to `read`, and on a page at a `url`, the list is empty and `open` does nothing. Without `seen`, `seen` does nothing. A page never gets the buttons or the address of the picture: only a finger on our own page can press them. Show `title` and `text` as text, never as HTML.

## Sounds

The screen has a buzzer, so it can beep and click but not talk.

- **A click for a tap.** The screen makes it itself, at the moment the finger lifts, so it does not wait for the server. Not for a drag, a hold that becomes one, two fingers or a palm. It does not know what is under the finger, so a tap on an empty place clicks too. Only while the screen has a cable and the server is there, and never between 22:00 and 7:00.
- **A gesture sounds like what it did**, softer than that click: up rises and down falls, left and right are ticks that get faster or slower, going Home rises and ends in one tick, holding and a tap of two fingers are two sounds apart, and a list that turns has a very soft one. By the same setting and the same rules as the click. Only when something happened: the server says it when it turned a page itself, or when the page draws something new within 0.3 s. One sound for a hand, so what was held does not click when the finger lifts.
- There are three sets (`src/gestures.ts`). `POST /api/screens/<id>/sounds` with `{ "set": 2 }` plays all seven of the second, 1.2 s apart, and gestures sound like that until the server starts again, then like the third. `"name": "up"` plays only that one, and `"ticks": [[20, 2, 14], [20, 4, 2]]` any other: how long each push is in microseconds, how many, and the rest after them in milliseconds. A tick is at most the third click, and all of it 80 ms, or the screen skips it.
- **A sound with a message**: `bell` or `timer`, each under a second. At most one in ten seconds for each screen. Between 22:00 and 7:00 only with the `level` `now`. A message that is older than a minute makes none. On a battery it works too.

- **A timer of a dashboard**: `await aplat.ring([end, end])`, moments in milliseconds, at most 20. The screen plays `timer` at each, and again every 20 seconds until it is stopped, at most 3 minutes. Always give all that still count: `aplat.ring([])` stops them all. Someone set it for that moment, so it rings at night too, with another dashboard on the screen, on a battery, and after a restart of the server. A preview rings nowhere.

It needs firmware from 27 December 2026 or later. Else a page cannot make a sound.

## Sensors

With `"sensors": ["house"]` in the settings, each screen gets a device in Home Assistant, like "Kitchen screen", with **temperature**, **humidity**, **battery** (only when it has one) and **connection**. They are real sensors, with units, history and long-term statistics. Restart the server after you change it.

- It is the same device that messages use, so there are not two. The server signs in to Home Assistant as a phone, which needs only the token that you gave. Home Assistant also makes a `device_tracker` for it, which stays "unknown".
- Until the screen has a `tooWarm`, the first two are called **Device temperature** and **Device humidity** and are among the diagnostics: the thermometer is in the case. After that they are the same sensors with the name Temperature and Humidity. Their id, like `sensor.kitchen_screen_device_temperature`, stays, but you can change it there.
- A change arrives within ten seconds. When a screen is away for more than a minute, `connection` is off and the others are "unavailable". When the *server* is away nothing says so: the last values stay.
- After a restart Home Assistant has the last values by itself. If you delete the device there, it comes back after about ten minutes. Take the connection out of `sensors` first.

Why this way, read in the code of Home Assistant 2026.12.3:

| | Needs | After a restart of Home Assistant | Units, history, a device |
|---|---|---|---|
| **As a phone (`mobile_app`)** | the token | the last value is back | yes |
| MQTT discovery | a broker with its own password, and knows by itself when we are away | back, when messages are kept by the broker | yes |
| `POST /api/states` | the token | gone, until we send again | units and history, but no device, no area, and no settings of its own |

## Test

`pnpm check` lets the compiler look at the server, its tests and `../e2e`. What `/api` answers is in `src/api.ts`, and the app reads the same types, so run `pnpm check` in `../app` too after a change there. The bytes that a screen and the server send are in `../protocol/tests/messages.txt`, and the tests of both read them.

`pnpm test` does that first, checks the parts, then runs everything in Electron with a pretend screen, on ports 4188 and 4189, and then with a pretend agent.

`src/areas.ts` decides what to send: pure functions, start reading there.
