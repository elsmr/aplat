# Installer

A web page that puts Aplat on a screen over USB. The reTerminal E1003 is the first one that it knows. It is made for a public https address and works the same from `localhost`. It uses [esptool-js](https://github.com/espressif/esptool-js) and knows no server.

- `src/install.ts`: the steps, for any page: `ways`, `choose`, `greet`, `look`, `install`, `connectBy`, `leave`, `askAplat`. Every failure is a `Stuck` with a reason, and `wordsOf` says what is true and what to do next.
- `src/cable.ts`: what the page and our firmware say to each other.
- `src/parts.ts`: what is in the flash of a screen, and what goes into it. `src/stuck.ts`: all the words.
- `src/page/`: the page, in React with the parts of `packages/aplat-design/`. `view.ts` is what it can show and in which words, `useInstaller.ts` the way from one to the next, and `Installer.tsx` draws it. The build renders the first view into `index.html`, so it is there before any script. On each step one title and one black button lead, the screen fills with ink as far as the work is, and the log says what the page does and what the screen answers. Neither the page nor our firmware says a password or a key there.
- `usb.html`: can this browser talk to the screen at all? `node one-file.ts` makes one file of it, for another computer.

## Another device

Everything about a device is one entry in `packages/eink-devices/devices.ts`. With `joins: 'cable'` it needs `cable`: its USB chip, how to recognise it, and the words for the person who holds it. The page takes the rest from there, also the picture. Aplat says which `model` it wants, and one that says none means the first.

What that entry cannot give is the firmware. Its image needs the name in `cable.firmware` and the partitions of `firmware/partitions.csv`, and `./firmware/<version>.bin` is only one file now, for the E1003.

## What it does

| Step | |
|---|---|
| Ask Aplat | Aplat opens this page in a new window and tells it the address of the server, the id and key of the screen, and its own version, which says which firmware fits |
| Find | The person chooses the screen in a list of the browser. When this browser was allowed to use exactly one that is on a cable now, the page goes on with that one by itself, also when it is plugged in later. Only an ESP32-S3 with 32 MB, not locked, goes on. Software that names the E1003 is enough, else the person has to say that it is one |
| Copy | Everything before the old software, 576 KB from Seeed's. It holds the Wi-Fi password, so it stays in the page. Who wants to go back can save it as a file. The rest of the 32 MB is public |
| Wi-Fi | Taken from that copy, or from our own settings. When there is none, or it does not work, the screen itself says which networks it hears, see below. `battery=none` stays too |
| Write | Settings, firmware, choice of version, bootloader, partition table, in this order. esptool-js compares a checksum of each piece |
| Start | Restarts it and reads its log: runs, joined, server found and key proven |

The copy of this page inside Aplat gets the firmware from its server, whatever version it asks for: the same one that the app offers over Wi-Fi.

It never writes to the flash of the display chip: that is a chip of its own, which this cable does not reach. The way back is the page of Seeed, https://sensecraft.seeed.cc/hmi/tools/firmware.

**Interrupted?** Starting again always works, because the chip itself takes programs over USB, and the page knows a half written screen. Meanwhile the glass keeps its picture. In the first half the old software still starts, after that the screen restarts again and again (tried in the emulator with Seeed's software).

When looking fails, the screen starts again with what it had. After looking, it waits and does not fall asleep. If the person goes away then, it does nothing until its switch goes off and on, or `leave` is called.

## Lost bytes

The USB chip in the screen holds about 128 bytes until the computer fetches them. A busy one comes too late, and then a piece is missing, in every program: `espflash` lost bytes in 3 of 4 reads of 256 KB. At 921,600 5 of 12 reads of 128 KB had a hole, at 460,800 1 of 8.

So everything goes in small pieces, 16 KB to read and 64 KB to write, each with a checksum, and only a damaged piece goes again. After three times, or when the chip does not listen any more, the page starts the chip by the lines of the cable and goes slower. It asks the person only when the chip does not answer even then, or when one piece failed nine times. The log after the start has no checksum: when a line of it is missing, the page starts the screen once more.

What esptool-js could do better is in `for-esptool-js.md`.

## How it gets the key

The key is never in an address. `test/aplat.html` is what Aplat has to do:

1. A click opens this page with `window.open`, without `noopener`.
2. This page sends its opener `{ aplat: 'installer' }`.
3. Aplat answers once, only to that window and only to the exact origin of the installer: `{ aplat: 'screen', server, id, key, version }`.

Loaded again, the page gets nothing and sends the person back to Aplat. Neither of the two may be served with `Cross-Origin-Opener-Policy: same-origin`, which would cut them apart.

The page may only talk to its own host (`Content-Security-Policy`). Still, whoever changes the hosted page can read keys and passwords. And any page can open this one and name a false server, so it shows which server it is.

## Trying it

Build the image, then open `http://127.0.0.1:5173/test/aplat.html` and press the button. It has a made-up key, so the screen runs but its server does not know it:

```sh
mkdir -p public/firmware
IMAGE=../installer/public/firmware/dev.bin ../firmware/run screen
pnpm install && pnpm dev
```

Every state, with a screen that only plays: `pnpm dev` and `/test/states.html`. The scenes are in `test/mock.ts`.

The conversation, without a screen: `pnpm dev` and `/test/aplat.html?pretend`. That is a screen that has Aplat but no Wi-Fi, in a home that is made up: `protocol/examples/pretend_screen.rs`, with the code of the firmware for the cable. With `QEMU=... pnpm dev` it is a new one. Then the real start program of the chip, the helper of esptool-js and our firmware run in Espressif's emulator (docs/08). It needs an image of `trial`, because `screen` waits for its display. The same for the tests:

```sh
QEMU=.../qemu-system-xtensa IMAGE=out/trial.bin pnpm test
```

The tests build two programs in `protocol/`, for the settings and for the cable, so they need `cargo`. `RUSTUP_TOOLCHAIN` chooses which.

## What the emulator cannot show

The USB chip and its speed, the size of the flash (the emulator has 16 MB, the test changes the answer), Wi-Fi, the real `screen`, WebUSB, and what the browser says when a cable is pulled out.

## The conversation over the cable

Our firmware takes commands over the same cable, at 460,800. The rules and all the lines are at the top of `protocol/src/cable.rs`; `src/cable.ts` is this side of it. So a wrong password takes seconds instead of a new install.

| The screen | What the page does |
|---|---|
| Answers `hello` | Says which version runs: the screen only says that when it starts, so the page starts it again. When Aplat knows a newer one, the first choice installs that and connects it. Else it is only connected, with `set`, `try` and `keep` |
| Has Seeed's software, or an Aplat that does not answer | Installs. A Wi-Fi that it knew comes along without a question |
| Has no Wi-Fi after that, or it does not work | Shows the networks that the screen hears, takes a password and tries it. Only what worked is written |

Nobody gets stuck on the cable. Every line has a checksum, and what got lost is said again. When the list of networks does not come, one can type a name. When an older version does not answer after the installation, the page asks for the Wi-Fi and installs once more with it. When the screen does not take the settings, the page offers the installation.

The screen looks for Aplat in its whole network when nobody answers at the address, so the page waits 90 seconds before it says that there is no connection.

`REACHED` in `src/stuck.ts` has the same words as the glass, and a test compares them with `protocol/src/notice.rs`. No text says where Aplat runs: it can be another computer than the one with the cable.
