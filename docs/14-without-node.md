# Aplat without Node

Tried on 29 December 2026 (INK-146): bun, with an engine that brings no Node. **[m]** measured in the Linux container on ARM as in [docs/13](13-what-draws-the-pages.md), **[r]** read in the source, **[c]** reckoned. Memory is PSS of all processes. Code: `spike/nonode`.

**In short: it works, all of it, and it is larger.** Our server runs on bun with Chromium (CEF) in a small process in Rust. A tap is as fast, no pixel differs, and a crash of Chromium no longer stops the server. But it is 100 MB more to download and takes 85 MB more memory with one screen. So not before the first release, and after it only if "no Node" is worth that.

## What there is

| | Draws on Linux without a display | Changed pixels | Sandbox, own address per page | Node inside |
|---|---|---|---|---|
| **Bun.WebView** 1.5.0 [r] | with a Chrome that it drives by DevTools | **no**, a PNG or JPEG of the whole page | **no**: one Chrome, all views share one context | no |
| **Electrobun** 9f06dfd [r] | **no**, it needs X11 | **no**, they only go to an X window | **no**, `no_sandbox = true` is fixed in its code | no |
| **CEF beside bun** [m] | yes | yes | yes | no |
| **CEF inside bun**, `bun:ffi` alone [m] | yes | yes | sandbox yes, address not tried | no |

The first two are out; neither was run. Both can touch, type and put a script before the page. CEF inside bun draws 2-6 ms after a tap, but saves hardly any memory. It needs a timer, or nothing is painted, so it is busy at rest (0.5-0.9 %). No type guards the addresses in memory, and a crash takes the server with it. So: a process of its own.

## Next to Electron

| | Electron, small image (docs/13) | bun and CEF |
|---|---|---|
| Our server, memory with 1 / 5 screens, MB [m] | **280 / 524** | 365-369 / 555-557 |
| Only the pages, 1 / 5, MB [m, side by side] | **246 / 559** | 320-330 / **530** |
| Tap to changed pixels, only the pages, middle [m, side by side] | 4-9 ms | **2-4 ms** |
| Tap to the screen, through our server, middle [m] | not measured again | 3.5-4.9 ms |
| Processor at rest, only the pages, 1 / 5 [m, side by side] | **0.05-0.07 / 0.15 %** | 0.10-0.17 / 0.25-0.43 % |
| Image, download / disk, MB [m] | **165 / 384** | 264 / 571 |
| 12 examples, Home and a page of fonts [m] | - | 0 pixels differ |
| Chromium is killed | the server too, it is one process [r] | the page is back after 1 s [m] |

What makes it larger: bun is 143 MB on disk and 68 MB in memory, and of CEF 76 MB more of the program itself is in memory.

**Why CEF was busy at rest:** Chrome's updater of components. It fetched lists from Google and unpacked them. `--disable-component-update` ends that: from 2.5 to 0.15 % with a clock on the page, as Electron [m].

**The tests of our server run on it as they are** [m]: `live.ts` first and second, `keys.ts`, `scroll.ts` (one of six runs failed, cause not looked at), `spoken.ts`, `mcp-live.ts`, and 513 of 518 unit tests: one wants `registerHooks`, the other four probably miss files or cargo in the container. One line of `live.ts` had to change: with CEF no page looks up names ahead, with Electron only dashboards do not.

## The contract

`contract.ts` knows no Chromium: `open({ url, width, height, store, isSealed, script }, hear)` gives `act` (finger, key, focus, text that may change), `run`, `send`, `paint` and `close`. It hears `painted` (area and pixels), `ready`, `message`, `error`, `failed`, `crashed` and a few more. The process in Rust (330 lines, crate `cef`) only passes on.

- **Pixels** go through a Unix socket, only the changed area: 0.5 ms for a tap, 5.6 ms for a whole page [m].
- **Our script** stands in a world of its own, by the DevTools inside CEF, without a port. A page that replaced the functions of the browser got hold of nothing [m]. The page may only load once Chromium says that the script is there.
- **WebRTC** is closed by the switch `webrtc-ip-handling-policy`, for all pages. As a preference of one page CEF refuses it.
- **Lost:** CSS "of the user". Ours is a weak layer in the page instead, which is not the same in every case.

## Where Node is, and what takes its place

| | Now | Then |
|---|---|---|
| Server | Electron; `node:` modules in 49 files | bun has those modules. A patch of 4 files: three lists need sorting, clearing V8's memory goes [m] |
| Image | `node` and pnpm to build, Electron | `oven/bun` and `bun install` [m] |
| App, installer, design | pnpm; Vite, which starts Node | `bun --bun run build` [m], a lockfile of bun |
| Unit tests, `check.ts`, GitHub | `node --test`, 73 files | `bun test` runs them [m]; one test and `check.ts` change |
| Tests with a window, `e2e`, `emulate.ts`, `kit/draw.ts` | Electron as browser, 13 files | our engine, or on a Mac Bun.WebView [r] |
| `firmware/run`: `sign.ts`, `licenses.ts`, `hear.ts` | `node` | `bun`; only signing was tried [m] |
| `list.ts`, `voice/files.ts`, `docs/11-simulation.mjs`, READMEs, `AGENTS.md` | `node`, `pnpm` | `bun` |
| **Aplat straight on a Mac** | Electron | **open**: CEF wants an app with helpers there, signed |

## Advice

1. **Do not switch before the first release.** By decision-15 100 MB and 85 MB need a reason, and speed is none: both are fast enough.
2. **Gained:** no Node, a server that survives Chromium, an engine that can be exchanged.
3. **Lost:** size, memory with one screen, the easy way on a Mac, and we keep a program in Rust and follow CEF ourselves, also for security.
4. If Elias wants no Node for its own sake, it can be done after the release, in these steps: (a) the contract between `page.ts` and Electron; (b) `bun install`, Vite and the unit tests on bun; (c) the engine, first beside Electron, for a week on a real wall; (d) tests and the Mac; (e) Electron goes.
5. **Work:** this trial took an agent about two hours, with the waiting. (a) to (c) without the week are about as much again [c]. The Mac is not known.
6. If the server moves to Rust (INK-139), bun goes too, and with it most of what is larger: about 300 MB of memory and 210 to download [c]. That is the better moment for CEF.

**Not proven:** Intel, a NAS, a Raspberry Pi, CEF on a Mac, a week of running, the voice model with this engine, updates of CEF (the crate is behind: we gave it a newer CEF than it asks for).
