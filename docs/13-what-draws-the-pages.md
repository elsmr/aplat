# What draws the pages

Tried on 28 and 29 December 2026 (INK-104): is there something lighter than Electron? **[m]** measured in the Linux container on ARM (3 processors, 3 GB, on a busy Mac), mostly two or three times, **[r]** read, **[c]** reckoned. Memory is PSS of all processes. The code of the trials is not in this folder any more. It is in the history, on the branch `hc/engine`.

**In short: we stay with Electron.** Nothing we tried needs clearly less memory, and Electron gives the smallest image, because Node is already in it. The rest of the image was what was large: it went from 345 to 165 MB to download, with the same pixels.

## The engines

Examples of the kit without our server; a tap turns 320 x 160 pixels black. Disk is the smallest whole image, with Node or Bun for the server where the engine has none.

| | Electron 45 | CEF 156 | chrome-headless-shell 161 | WPE WebKit 2.54 |
|---|---|---|---|---|
| Memory, 1 / 5 pages, MB [m] | **255-270** / 560-582 | 301-318 / **504-532** | 359-372 / 822-930, with Node that drives it | 370-414 / 1249-1277 |
| Tap to changed pixels, middle [m] | 4-7 ms, once 17 | **2-4 ms** | 61-130 ms | 12-32 ms |
| Processor at rest, only a clock, in % of a core [m] | 0.3-4 | 3-16 | 1-14 | 0.2-0.9 |
| Smallest image, disk / download, MB | **384 / 165** [m] | 555 / 225 [c] | 455 / 185 [c] | 625 / 225 [c] |
| The examples and Home against Electron [m] | - | 0 pixels differ | same layout, up to 1 % differs, at edges of letters | the same, and photos get other dots |
| Sandbox between pages, in Docker with our rules [m] | yes | yes | yes | **does not start** |
| Only its own address [m] | yes | yes, with a setting for WebRTC | **WebRTC got out**, also with the switch against it | yes |
| Inside a program in Rust [r] | no, beside it | **yes**, crate `cef` | no, beside it | yes, through C |

- **CEF** does all that `page.ts` needs: changed areas, a session, proxy and sandbox for each page, typing [m]. The preload would need DevTools or code in the page's own process [r]. A page loses nothing.
- **chrome-headless-shell: out**, for speed and WebRTC. It only gives a PNG of the whole page, to unpack and compare. A page loses nothing else.
- **WPE: out**, for the sandbox. That needs rights that Docker keeps back, and only started as root with all of them; memory is without it [m]. A page loses WebRTC, `corner-shape` and `interpolate-size` [m]. Changed areas and scripts apart from the page are there.
- **Servo 0.9.0: out, not built.** On Linux with ARM its sandbox says "not supported" and ends the program [r].
- **Blitz 0.3 beta: out, not built.** It runs no scripts [r].

## Our server, apart from the engine

Windows only pretend, screens are connected [m]:

| | Node 26 | Bun 1.5.0 |
|---|---|---|
| Memory, 1 / 5 screens | 126-145 / 147-165 MB | **60-65 / 72-73 MB** |
| Processor at rest | 0.2-0.4 % | 0.1-0.4 % |
| 476 unit tests | all | all but two: a list that needs sorting, and a test with `registerHooks` |
| lz4-napi, node-ical, onnxruntime-web | yes | yes, the same text from the same recording |

So it runs on Bun, but beside Electron that saves nothing: Node is in there anyway. All of Aplat took 289 MB with 1 screen and 533 with 5 then, and takes 280 and 524 now [m]; CEF with a server on Bun would take about 370 and 590 [c].

## The image

Of 972 MB on disk, 281 were Electron. Not used at all: LLVM and Mesa for graphics cards (185), other builds of onnxruntime-web (130), Perl and the icons of GTK (64), most of Git (45). Since 29 December `Dockerfile` copies only what is needed into an empty image, see [docker/README.md](../docker/README.md).

What it could have lost [m]: 13 pages and a page full of fonts are the same in every byte, with photos; all unit tests pass, with Git; a spoken sentence becomes text; https, names, time zones and languages work; taps are as fast. The first try had lost DejaVu, the font behind `monospace`, and only one check of `live.ts` showed it. So now the build looks for the fonts. The second had lost the part of Git that speaks https.

## Less memory

| | Saves [m] | |
|---|---|---|
| Network without a process of its own | 7 to 12 MB | Done. That process has no sandbox anyway |
| Pictures forgotten at once | nothing at rest, up to 70 MB after 200 taps | Done |
| Pages that nobody looks at are closed | about 60 MB each [c] | A ticket. An old try is on the branch `hc/lean` |
| Plain JavaScript in the image | 0 to 40 MB, not steady | Not now |
| A GPU process inside the main one | nothing, and touches are slower | No |

## Advice

1. **Stay with Electron** for the first release and after it.
2. After the first release: close pages that nobody looks at (a day).
3. **Budget:** 170 MB to download, 390 on disk, 295 MB of memory with 1 screen and 530 with 5, 10 ms from tap to pixels, 1 % of a core at rest. `docker/measure` measures it.
4. Bun alone is no reason to change. If the server moves to Rust (INK-139), **CEF is the engine that fits inside it** and draws the same pixels. That saves the JavaScript of the server, not Chromium: about as much memory as today. Two to three weeks [c]. First find out why it is so busy at rest.
5. Look again at WPE when its sandbox runs in Docker, and at Servo when it has one on ARM.

**Not proven:** Intel, a NAS, a Raspberry Pi, a week of running.
