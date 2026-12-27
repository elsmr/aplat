# reterminal-e1003

Custom software for the Seeed reTerminal E1003 (10.3" 1872x1404 e-ink, ESP32-S3, IT8951, touch): a home dashboard written as a web app, with the fastest refresh the hardware allows.

Status: photo, video and 60 fps motion run on the device. Next: less ghosting.

## What the hardware allows

The ESP32-S3 cannot reach the panel. It sends pixels over SPI to an IT8951, which owns the refresh timing. That chip is the limit, not the panel, Wi-Fi or the browser.

| Route | What you get | Basis |
|---|---|---|
| Stock firmware commands, DU | ~3 updates/s | measured by others on an E1003 |
| Starting the IT8951's 16 engines ourselves | 60 fps motion for simple shapes | measured on this unit |
| Same, with our own waveform in the chip's memory | 640x360 video at 16 fps with grays and faint traces; dragging a box by touch | measured on this unit |
| Second ESP32-S3 wired to the panel | 60 Hz with up to ~20% of the screen moving, ~40% interlaced | simulated; needs new wiring |
| Same with an ESP32-P4 | 60 Hz full screen may fit | simulated; the tightest case is on the limit |
| Panel moved to a Modos Glider (FPGA) + Raspberry Pi | 60 Hz, full screen | calculated; this panel is listed but not marked tested |

## Plan

1. Get rid of the ghosting in fast updates, see [docs/07](docs/07-ghosting-and-waveforms.md).
2. Web app in headless Chromium on a home server. It streams changed 1-bit rectangles to the ESP32 and gets touch back.
3. UI kit: own small web kit following Mudita's rules, which is Android only itself.
4. Optional: the Glider. The web app stays the same.

## Research

- [Hardware](docs/01-hardware.md): wiring, connectors, flashing, backup, touch
- [Modos, Glider, Caster](docs/02-modos.md): how 60 Hz works, moving the panel, prices
- [Fast refresh without an FPGA](docs/03-fast-refresh.md): timings and limits
- [Web UI](docs/04-web-ui.md): kits, streaming, rules for 1-bit UI
- [IT8951 firmware](docs/05-it8951-firmware.md): why it runs one update at a time, and a way around it
- [60 Hz on an ESP32](docs/06-60hz-on-an-esp32.md): smarter algorithms for driving the panel directly
- [Ghosting and waveforms](docs/07-ghosting-and-waveforms.md): what the chip's own tables do, and ideas to beat them
- [When the screen wakes](docs/11-when-the-screen-wakes.md): one design for cable and battery, and who draws the clock
- [Trying the driver on the device](docs/09-driver-on-the-device.md): which tests, in which order, and what to look at

Paths in these files that start with a project name point to source clones in `.scratch/research/src/`, which is not in git.
