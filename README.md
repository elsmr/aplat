# reterminal-e1003

Custom software for the Seeed reTerminal E1003 (10.3" 1872x1404 e-ink, ESP32-S3, IT8951, touch): a home dashboard written as a web app, with the fastest refresh the hardware allows.

Status: research only. Nothing has run on the device yet.

## What the hardware allows

The ESP32-S3 cannot reach the panel. It sends pixels over SPI to an IT8951, which owns the refresh timing. That chip is the limit, not the panel, Wi-Fi or the browser.

| Route | Updates/s | Basis |
|---|---|---|
| Stock, DU mode | ~3 | measured by others on an E1003 |
| Stock, A2 mode | 4-7 in part of the screen | sources conflict, heavy ghosting reported |
| Stock, own waveform in the IT8951 | maybe 10-25 in a small window | idea, untested, see below |
| Panel moved to a Modos Glider (FPGA) + Raspberry Pi | 60, full screen | calculated; this panel is listed but not marked tested |

## Plan

1. Back up the 32 MB flash. Bench on the device: DU and A2 at several temperatures, two regions at once, SPI clock from 10 to 24 MHz.
2. Web app in headless Chromium on a home server. It streams changed 1-bit rectangles to the ESP32 and gets touch back.
3. UI kit: own small web kit following Mudita's rules, which is Android only itself.
4. Optional: the waveform experiment, or the Glider. The web app stays the same.

## Waveform experiment

The IT8951 has a host command that writes to its memory (`MEM_BST_WR`, 0x14) and documented registers for its LUT engines. If the waveform table can be found in that memory, the ESP32 could replace it with one-scan steps (drive black, drive white, leave alone) and keep the per-pixel state itself, as Caster does. It would live in RAM, so a power cycle undoes it. Unknown: where the table is, whether a patch takes effect, and the fixed cost per update. Drive must stay balanced or it can damage the panel.

Estimate for 256x256: 11.8 ms scan + 13 ms for 2-bit pixels at 10 MHz + 14 ms commands = 39 ms, about 25/s. If each update also needs the 50 ms wait others found after a load, about 11/s.

## Research

- [Hardware](docs/01-hardware.md): wiring, connectors, flashing, backup, touch
- [Modos, Glider, Caster](docs/02-modos.md): how 60 Hz works, moving the panel, prices
- [Fast refresh without an FPGA](docs/03-fast-refresh.md): timings and limits
- [Web UI](docs/04-web-ui.md): kits, streaming, rules for 1-bit UI

Paths in these files that start with a project name point to source clones in `.scratch/research/src/`, which is not in git.
