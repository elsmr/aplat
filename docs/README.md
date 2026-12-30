# For who builds Aplat

Aplat keeps a web page open for each screen and sends what changes, in black and white. Touches and buttons go back to the page. How to start it from the source, and all its settings and commands, is in [server](../server/README.md). To use Aplat, read the [guide](guide/start.md).

| Folder | What it is |
|---|---|
| [`server/`](../server/README.md) | keeps a page open per screen, sends what changes, talks to apps and agents |
| [`dashboards/`](../dashboards/README.md) | what comes with Aplat: Home, and examples |
| [`skills/`](../skills/e-ink-pages/SKILL.md) | what we know about good pages, for coding agents. MCP and each new project of `npm create @elsmr/aplat` tell the same text |
| [`cli/`](../cli/README.md) | the command `aplat`: make a dashboard on your own computer, without a server |
| `app/` | the app: screens, dashboards and data |
| `firmware/`, `protocol/`, `it8951/` | what runs on the screen, what it says to the server, its display chip |
| [`installer/`](../installer/README.md) | puts the firmware on a screen over USB, from a web page |
| [`docker/`](../docker/README.md) | runs the server on a NAS or another computer that is always on |
| `packages/` | what the others build on, see below |
| `drive/`, `media/` | experiments: driving the panel directly, video |

## Packages

Each has its own outside, in `exports`, and a README with a use of it. `server/`, `app/`, `cli/` and `installer/` use them by their name and never each other. `packages/rules.test.ts` holds that. They run from the source, without a build. All are private: `cli/pack.ts` puts what the command uses of them inside `@elsmr/aplat`.

| Package | What it is |
|---|---|
| [`aplat-api`](../packages/aplat-api/README.md) | all that Aplat can do for a program, and the way into one |
| [`aplat-dashboard`](../packages/aplat-dashboard/README.md) | what a dashboard is, how one is read and sent, and what is wrong with its page |
| [`aplat-kit`](../packages/aplat-kit/README.md) | all that a page can use, and the home of Demo |
| [`aplat-core`](../packages/aplat-core/README.md) | how all of it reads what comes from outside |
| [`aplat-design`](../packages/aplat-design/README.md) | the brand, and the components of the app and the installer |
| [`eink-emulator`](../packages/eink-emulator/README.md) | how a page looks on e-ink. Knows nothing of Aplat |
| [`eink-devices`](../packages/eink-devices/README.md) | what e-ink devices are like |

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

## Notes

- [Hardware](01-hardware.md): wiring, connectors, flashing, backup, touch
- [IT8951 firmware](05-it8951-firmware.md): why it runs one update at a time, and a way around it
- [Ghosting and waveforms](07-ghosting-and-waveforms.md): what the chip's own tables do, and ideas to beat them
- [When the screen wakes](11-when-the-screen-wakes.md): one design for cable and battery, and who draws the clock
- [Packages](15-packages.md): what a dashboard is made of, what may be in it, and its versions
- [Safe updates](08-safe-updates.md): new versions over Wi-Fi, and going back by itself
- [Trying the driver on the device](09-driver-on-the-device.md): which tests, in which order, and what to look at
- [A dashboard in an ordinary browser](16-dev.md): what is the same as on the glass, and what is not
- Old notes on other hardware: [Glider and Caster](research/02-modos.md), [limits without an FPGA](research/03-fast-refresh.md), [web pages on e-ink](research/04-web-ui.md), [60 Hz on an ESP32](research/06-60hz-on-an-esp32.md)
