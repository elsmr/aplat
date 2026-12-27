# From the box to the wall

For someone who bought a reTerminal E1003 yesterday and has a computer, Wi-Fi and nothing else. A plan: most of it is not built. To look at: `.scratch/onboarding/index.html`.
**(r)** read, **(m)** measured, **(c)** reckoned, **(g)** guessed; no mark is a proposal.

## Today

It cannot be done. The code is not published anywhere (m: no git remote), and a person would need about 14 steps, a Mac and a morning (g): USB driver, Rust, `espflash`, Node, builds, a key, `screens.json`, settings written to 0x9000 (nothing says how), a server in a terminal (r: `firmware/run`, `server/README.md`, `protocol/src/settings.rs`). And then:

- None of the eight examples works without Home Assistant or an account; only `morning` does a part (r: `kit/examples/*/dashboard.json`).
- The screen says "No Wi-Fi. Trying again", without a next step (m: `firmware/notices`, unpacked).
- The shop promises 6 months on the battery, with one picture a day ([r](https://www.seeedstudio.com/reTerminal-E1003-p-6731.html)). Ours lasts 16 to 25 hours (c: `.scratch/research/fresh/06-energy.md`). **We must say this before the install.**

## What the box brings, and what others do

- **Seeed:** join the Wi-Fi of the screen, choose yours, make an account, type a code; or their phone app. After 30 seconds it sleeps and no computer sees it, until the green button ([r](https://wiki.seeedstudio.com/getting_started_with_reterminal_e1003/)).
- **No way in without a cable.** Since version 2.0 it updates over Wi-Fi ([r](https://sensecraft-hmi-docs.seeed.cc/en/release-notes/firmware/)), but only from Seeed's own address, and its Bluetooth commands know no other server (m: texts in their 2.0.1 firmware).
- **The way back is easy:** their web page writes the old software by cable ([r](https://sensecraft.seeed.cc/hmi/tools/firmware)).

| (r) | Steps (c) | Cable | Account | Good | Where people get stuck |
|---|---|---|---|---|---|
| Seeed's own | 6 | no | yes | a phone is enough | asleep after 30 s, 2.4 GHz |
| [TRMNL](https://help.trmnl.com/en/articles/9416306-how-to-set-up-a-new-device) | 4 | no | yes | the screen says each step | [5 GHz, WPA2/3 mix, router](https://help.trmnl.com/en/articles/10193157-device-wi-fi-troubleshooting) |
| [FrameOS on the E1003](https://frameos.net/guide/flasher/) | 4 | yes | no | no server at all | Mac driver, cable, only Chrome or Edge |
| [HA Voice](https://support.nabucasa.com/hc/en-us/articles/25918770371229-Getting-started-with-Home-Assistant-Voice-Preview-Edition) | 8 | no | no | Wi-Fi by Bluetooth (Improv) | needs Home Assistant |

[WLED](https://kno.wled.ge/basics/getting-started/) has a hotspot with a QR code, [Sonos](https://www.sonos.com/en-us/guides/setup) an app that finds the device, but an account. [ESPHome](https://esphome.io/install/getting-started/) and [Inkplate](https://docs.soldered.com/inkplate/10/quick-start-guide/) are for people who write settings or code. [Tesserae](https://tesserae.ink/) is nearest to us: server at home, one click in Home Assistant, pages by an agent (all r). **FrameOS is the one to beat:** we win only with what comes after: live changes, touch, pages in your words.

## The journey

| Min (g) | You | The screen | Aplat |
|---|---|---|---|
| 0 | Get Aplat for Mac or Windows, open it | | says: cable, Wi-Fi password, a socket |
| 3 | Plug in, switch to ON | Seeed's welcome | finds it by itself |
| 4 | Install | "Hello. Next: choose your Wi-Fi in Aplat" | copy of the old settings, then writes for about a minute (c) |
| 5 | Choose Wi-Fi, type the password | "Joining Kastanje" | the networks that **the screen** hears; right or wrong at once, by cable |
| 6 | Room and town | **time, date, weather, month** | town guessed from the time zone |
| 8 | Another page, or the link of your calendar; then to the wall | your day | Today, Month, Photo |

One program, no account, one thing to type. The next morning: "Kitchen was alone from 23:10 to 7:05", with three choices: keep this computer awake ([possible](https://www.electronjs.org/docs/latest/api/power-save-blocker), r), move Aplat to a small box, or leave it.

## What we decided, and against what

**Where Aplat lives: first on the computer, then on a box.**

| | For | Against | |
|---|---|---|---|
| Program on Mac or PC | there already, free, our server is Electron | sleeps | **start here** |
| Home Assistant app, also on a small box bought for it ([Green](https://www.home-assistant.io/green/), 179 €, r) | one click, always on, its sign-in | [only on Home Assistant OS](https://www.home-assistant.io/common-tasks/os/apps/) (r); Electron there never tried, speed not measured | **second** |
| Server of ours | a phone is enough | account, costs, keys of homes with us; our pictures travel unencrypted (r: `.scratch/research/trmnl-split.md`) | no |
| Screen alone | nothing to run | works out nothing new (decision 12) | **the floor under all**: clock, date, three pages |

So the smallest honest thing is a program plus stored pages.

- **Install inside the program, not on a web page.** Electron has Web Serial and WebUSB on 127.0.0.1 (m: 45.8.2). A web page would need https or localhost, and Chrome, Edge or [Firefox](https://hacks.mozilla.org/2026/05/web-serial-support-in-firefox/), not Safari (r).
- **The driver is the worst step.** Windows 11 mostly has it; a Mac needs WCH's and a yes in the settings ([r](https://wiki.seeedstudio.com/getting_started_with_reterminal_e1003/)). `esptool-js` can talk to this chip through WebUSB without a driver (r: `src/webusb.ts`); on a Mac nobody tried. **Ten minutes to find out.**
- **Copy 576 KB, not 32 MB.** Settings lie before 0x90000, the rest is public (m: their partition table). 6 seconds instead of 6 minutes at 921,600 (c).
- **Wi-Fi by cable, later on the glass.** Improv has no field for a server or key (r: `.scratch/research/fresh/04-device.md`). A hotspot or Bluetooth needs a second network or a phone app, while our screen has touch and can show a keyboard, as FrameOS does (r).
- **Trust by cable.** Aplat writes a key of its own to each screen. Both prove it later, it never travels by Wi-Fi (r: `protocol/src/key.rs`).
- **Without an agent:** first ready pages with two or three choices; then the Claude app, whose extensions install with a double click ([r](https://claude.com/docs/connectors/building/mcpb)); then a coding agent. "Say what it should show" leads only when one of these is there.
- **Only a phone:** not yet, borrow a computer once. An iPhone cannot write to the screen; Android 17 may, on some phones ([r](https://groups.google.com/a/chromium.org/g/blink-dev/c/HBJ-uYFvkpM/m/VzlWtw4rAAAJ)).

## When it goes wrong

The screen says what is true and then the next step; the words are in the picture.

- **Before the screen can speak:** red light but no USB is a cable that only charges, USB without a port is the driver, nothing at all is the switch or sleep.
- **Wi-Fi:** the list comes from the screen, so 5 GHz is never in it. WPA3 alone is grey, our Wi-Fi library cannot do it (r: `fresh/04-device.md`).
- **Guest network or firewall:** Aplat compares both addresses. It asks Windows early, because a "no" there [stays](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules) (r).
- **Second screen:** the same from minute 3, about three minutes (g). **TRMNL:** enter our address in its own Wi-Fi page. **Kindle:** open an address; today that has a key of 64 characters in it, so it needs a short one and a yes in Aplat. Neither was tried for real.
- **Moving Aplat:** copy pages, keys and screens to the box. The old one tells each screen the new address; a screen keeps the old one until the new one works.
- **Giving away:** "Remove" empties Wi-Fi, key and stored pages. Without Aplat: both white buttons for ten seconds.

## Architecture

| Program | Where | Says | Holds | New versions | When it is gone |
|---|---|---|---|---|---|
| **Aplat**: app, server, data, installer | computer, later box | asks apps, sends changed parts | keys of apps and screens, dashboards | itself, or the app store of Home Assistant | screens keep three pages and the clock |
| **Firmware** | E1003 | touches, battery | Wi-Fi password, its key, pages | from Aplat by Wi-Fi after a yes; goes back by itself (r: `docs/08`) | |
| **Our web page** | internet | both programs, signed | nothing of anybody | | all goes on |

The firmware travels inside the program: one version for both, server first.

- **Differs:** decision 3 wants a home server, this starts on a computer. INK-44 wants Improv and a browser. `architecture.md` draws iCalendar, the code has none (r: `server/src/settings.ts:39`). "The key of the owner" in `docs/08` becomes that of the makers.
- **Stays:** server, protocol, key check, updates, MCP, kit, TRMNL and Kindle. **Changes:** `run` and `settings_image` move into the installer. `screens.json` goes to the data folder of the person. `/api` answers only this computer (r: `isLocal`, `server.ts`); a phone needs a way in.

## What to build, in order

| # | What | Size | Needs |
|---|---|---|---|
| 1 | Try WebUSB on a Mac without the driver | small | a person, a screen |
| 2 | Installer in the app: find, copy, write, settings | medium | `app/` |
| 3 | Firmware talks by cable: networks, joined or why not, address. New words on the screen, also for an empty battery | medium | - |
| 4 | Pages Today, Month, Photo, with choices and no account | medium | `app/`, kit |
| 5 | Calendar by its secret link ([r](https://support.google.com/calendar/answer/37648)) | small | 4 |
| 6 | Stored pages, clock without server (INK-64, 65) | medium | being built |
| 7 | Program for Mac and Windows: starts by itself, updates itself, signed | large | 2, certificates |
| 8 | **A stranger tries it, with a clock** | small | 1 to 7 |
| 9 | Wi-Fi and password on the glass | medium | 3 |
| 10 | New address, new Wi-Fi and "empty yourself" by Wi-Fi | medium | protocol |
| 11 | The app from a phone, with a code from the screen | medium | `app/` |
| 12 | Home Assistant app; measure it on a Green first | large | 11 |
| 13 | Moving Aplat; extension for the Claude app; short address for Kindle; a real TRMNL and Kindle | small each | 7, 10 to 12 |

**Only the owner can decide:** whether to publish it, with which name and licence. Whether to pay for signing (r): without it [Macs](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) and [Windows](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) warn or refuse; the cheap way for Windows is not open to single persons in Europe. Whether "needs the cable" is good enough for strangers.
