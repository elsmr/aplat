# Aplat

Custom software for the Seeed reTerminal E1003 (10.3" 1872x1404 e-ink, ESP32-S3, IT8951, touch): a home dashboard written as a web app, with the fastest refresh the hardware allows.

Status: a server draws dashboards as web pages, and the screen shows them live, takes touch, goes on alone when the server is away and gets new versions over Wi-Fi.

| Folder | What it is |
|---|---|
| [`server/`](server/README.md) | keeps a page open per screen, sends what changes, talks to apps and agents |
| `dashboards/`, [`kit/`](kit/rules.md) | the Home dashboard; what agents build new ones with, and examples |
| `app/`, [`design/`](design/README.md) | the app: screens, dashboards and data; its brand and components |
| `firmware/`, `protocol/`, `it8951/` | what runs on the screen, what it says to the server, its display chip |
| [`installer/`](installer/README.md) | puts the firmware on a screen over USB, from a web page |
| [`docker/`](docker/README.md) | runs the server on a NAS or another computer that is always on |
| `devices/`, [`emulator/`](emulator/README.md) | what e-ink devices are like, and how a page looks on them |
| `drive/`, `media/` | experiments: driving the panel directly, video |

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

1. From the box to the wall without a terminal, see [docs/10](docs/10-from-the-box-to-the-wall.md).
2. Optional: the Glider. The dashboards stay the same.

## Research

- [Hardware](docs/01-hardware.md): wiring, connectors, flashing, backup, touch
- [IT8951 firmware](docs/05-it8951-firmware.md): why it runs one update at a time, and a way around it
- [Ghosting and waveforms](docs/07-ghosting-and-waveforms.md): what the chip's own tables do, and ideas to beat them
- [When the screen wakes](docs/11-when-the-screen-wakes.md): one design for cable and battery, and who draws the clock
- [Safe updates](docs/08-safe-updates.md): new versions over Wi-Fi, and going back by itself
- [Trying the driver on the device](docs/09-driver-on-the-device.md): which tests, in which order, and what to look at
- Old notes on other hardware: [Glider and Caster](docs/research/02-modos.md), [limits without an FPGA](docs/research/03-fast-refresh.md), [web pages on e-ink](docs/research/04-web-ui.md), [60 Hz on an ESP32](docs/research/06-60hz-on-an-esp32.md)

## Licence and security

[MIT](LICENSE). What others made is in [THIRD-PARTY.md](THIRD-PARTY.md). Aplat holds the keys of your apps: [SECURITY.md](SECURITY.md) says what it keeps, what a page can do, and how to report a problem.

Aplat is not made or checked by Seeed, nor by the makers of the apps that it shows.
