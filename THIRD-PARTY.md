# What others made

Aplat is under the [MIT licence](LICENSE). These parts are not ours and keep their own.

## In this repository

| Part | From | Licence |
|---|---|---|
| `kit/fonts`, `dashboards/home/fonts/inter-*`, the letters in `protocol/src/alone/letters.bin` and `firmware/notices` | [Inter](https://github.com/rsms/inter) | OFL 1.1, [text](kit/fonts/inter.LICENSE) |
| `dashboards/home/fonts/clock-*` | six typefaces, changed | OFL 1.1, [names and text](dashboards/home/fonts/clock.LICENSE) |
| `design/fonts` | [Special Gothic](https://github.com/alistairmccready/Special-Gothic) | OFL 1.1, [text](design/fonts/OFL.txt) |
| `kit/icons.js`, `dashboards/home/icons.ts`, `protocol/src/alone/signs` | [Lucide](https://lucide.dev), some from Feather | ISC and MIT, [text](kit/icons.LICENSE) |
| `design/logos` | see [there](design/logos/README.md) | each its own |
| `kit/photos` | [Reine](https://commons.wikimedia.org/wiki/File:Reine,_Norway_(Unsplash).jpg) and [Lofoten](https://commons.wikimedia.org/wiki/File:Lofoten,_Norway_(Unsplash_dVV1h3odR9s).jpg) | CC0 |
| `firmware/bootloader.bin` | [ESP-IDF](https://github.com/espressif/esp-idf) of Espressif, see [docs/08](docs/08-safe-updates.md) | Apache 2.0, [text](LICENSES/Apache-2.0.txt) |
| `firmware/build.rs` | [esp-generate](https://github.com/esp-rs/esp-generate) | MIT or Apache 2.0, the [text](LICENSES/Apache-2.0.txt) of the second |
| `docker/seccomp.json` | [Docker's list](https://github.com/moby/profiles/blob/main/seccomp/default.json), changed: it also allows `clone`, `unshare` and `chroot` | Apache 2.0, [text](LICENSES/Apache-2.0.txt) |
| `server/test/calendars` | tests of [node-ical](https://github.com/jens-maus/node-ical) | Apache 2.0, [text](LICENSES/Apache-2.0.txt) |
| the curve in `server/src/battery.ts` | [Seeed](https://github.com/Seeed-Projects/OSHW-reTerminal-Series-E-D) | MIT |

## In what we give out

What is made at each build says what is in it:

| | Where |
|---|---|
| The app | `/assets/licenses.txt` |
| The installer | `licenses.txt`, next to its page |
| The firmware | `<version>.licenses.txt`, next to `<version>.bin`, and `/app/firmware/aplat.licenses.txt` in the image |
| The image | the two of app and installer in `/app/app/dist` and `/app/installer/dist`, that of each firmware next to it; `/app/server/node_modules/electron/dist` for Electron and Chromium; `/usr/share/doc/*/copyright` for Debian; the folder of each package in `/app/node_modules/.pnpm`, and below for those without a text |

The image also has these packages, which bring no text of their own:

- `onnxruntime-web` and `onnxruntime-common`: Copyright (c) Microsoft Corporation, MIT. [What is inside them](https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt).
- In the program of `lz4-napi`: `lz4_flex`, Copyright (c) 2020 Pascal Seitz, `twox-hash`, Copyright (c) 2015 Jake Goulding, and `napi`, Copyright (c) 2020 LongYinan, all MIT, and `libloading`, Copyright (c) 2015 Simonas Kazlauskas, ISC.
- `guid-typescript`: Copyright (c) Nicolas, ISC.

The text of MIT is in [LICENSE](LICENSE), that of ISC at the start of [kit/icons.LICENSE](kit/icons.LICENSE).

The speech model is not in the image. Who wants it fetches it: [Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra) by Moondream, from Parakeet TDT 0.6B v3 by NVIDIA, [in this form](https://huggingface.co/Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx) by Olicorne, CC BY 4.0.
