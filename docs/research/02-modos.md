# Modos / Glider / Caster / Enchanter: what applies to the E1003 (2026-12-24)

> **Old research, from December 2026.** Some of it is wrong by now and nobody corrects it. What we do now is in the [README](../../README.md) and in [07](../07-ghosting-and-waveforms.md).

A name with a path, like `glider/README.md`, is a file in the project of that name, as it was then: [Glider](https://gitlab.com/zephray/glider), [Caster](https://gitlab.com/zephray/Caster), [Enchanter](https://gitlab.com/zephray/enchanter), [Paperboy](https://gitlab.com/zephray/paperboy), [M5GFX](https://github.com/m5stack/M5GFX), [epdiy](https://github.com/vroland/epdiy), [FastEPD](https://github.com/bitbank2/FastEPD). `README:` alone is that of Glider. Crowd Supply blocks direct fetch (403), so those pages were read through a search index: treat stock state as "last indexed".
Labels: **[calc]** = my arithmetic from cited numbers, **[inf]** = inference, **[unverified]** = not confirmed.

> The CPU limits for an ESP32 below assume one pixel at a time and are too low. See [06](06-60hz-on-an-esp32.md).

## Bottom line
1. Caster's trick is an algorithm: a small state machine per pixel, run every panel frame. The FPGA is only there because it must read-modify-write ~158 Mpx/s.
2. It cannot run on the stock E1003. The panel's data and gate lines go to the IT8951, not the ESP32-S3 ([schematic](https://files.seeedstudio.com/wiki/reterminal_e10xx/img/e1003/202004522_reTerminal_E1003_V1.0_SCH_251231.pdf), sheets 6 and 7), and the IT8951 runs its own waveforms.
3. The same author ported it to an ESP32-S3 with a directly wired panel: ~57-60 fps, but only for 69,120 state pixels (paperboy). That is 2.6% of 1872x1404 **[calc]**.
4. Real 60 Hz full-screen on this panel: move it to a Glider (cheapest source is the $199 6" kit) plus a Raspberry Pi running a browser. The author's firmware has an 1872x1404 timing that computes to 60.09 Hz, but ED103TC2 is not marked as tested.

## 1. How Caster gets 60 Hz
**Per-pixel state.** 16 bits per pixel: mode, stage, 6-bit frame counter, previous value (caster/rtl/pixel_processing.v:44 ff). Every pixel is its own update region (glider/README.md:883), so a new input frame is accepted on every panel frame instead of every ~100 ms.

**Early cancellation.** If the target flips mid-drive, the pixel reverses at once and the counter becomes `total - remaining + 1` (pixel_processing.v:158), so it is driven back only for about as long as it had been driven.

**Waveform length.** Fast mono drives 9 frames each way (glider/fw/User/caster.c:34; caster/rtl/defines.vh defaults).
- 9 frames = 150 ms at 60 Hz, 120 ms at 75 Hz, 106 ms at 85 Hz **[calc]**.
- `MIN_DRV = 2` blocks a new reversal for 2 frames, so a pixel can flip every 3rd frame at most: 20 flips/s at 60 Hz **[calc]**.
- So "60 Hz" is the rate at which motion is sampled and started. Full black/white still takes ~100-150 ms.

**Greyscale.** The hybrid mode drives black/white first, then runs a 16-level waveform once the image is quiet (README:897). That grey stage is not cancellable (pixel_processing.v:114). E Ink greys want 85 Hz; 60 Hz "can be made to work with some effort in some cases" (README:1129).

**Latency.** Processing delay is <20 us (README:66). That excludes the host and the particle movement.

### Numbers for 1872x1404 (2,628,288 px)
| Item | Value | Basis |
|---|---|---|
| Active pixel rate at 60 Hz | 157.7 Mpx/s | [calc] |
| Pixel clock, author's timing | 162 MHz / (1912 x 1410) = 60.09 Hz | glider/fw/User/config.c:169 ff (commented out), [calc] |
| Pixel clock, CVT-RBv2 | 169 MP/s at 60 Hz, 243 at 85 Hz | README:1114-1115 |
| State traffic at 60 Hz | 157.7M x (2 B read + 2 B write) = 631 MB/s | [calc]; same method as README:901 |
| State size | 5.26 MB at 16 bit, 1.31 MB at 4 bit, 0.66 MB at 2 bit | [calc] |
| Panel bus | 0.25 B/px = 39.4 MB/s | [calc] |

**What needs hardware:** the state bandwidth (Glider has 16-bit DDR3-800, rated 360 MP/s, README:1103), 4 pixels per clock in a pipeline (README:860), and live DVI/DP input.
**What is only algorithm:** the counters, cancellation, mono-then-grey, dithering, flip cap and auto-clear. The FPGA is small: 1704 FF, 2531 LUT6, 60 KB BRAM (README, "Resources Utilization").

**ESP32-S3 against the same job**
- Octal PSRAM at 80 MHz DDR peaks at 160 MB/s. Measured: ~84 MB/s read with 64 B cache lines (github.com/project-x51/esp32-s3-memorycopy/issues/2), 88 read / 49 write (github.com/tlack/babytalk, docs/BENCHMARKS.md).
- Full screen, state in PSRAM plus a 1-bit image, at 84 read / 49 write **[calc]**: 4-bit state gives at most ~22 Hz, 2-bit state ~40 Hz. This assumes all state is rewritten each frame and nothing else uses the PSRAM.
- CPU: 480M cycles/s / 157.7M px = 3.0 cycles per pixel using both cores **[calc]**. Paperboy used ~29 (section 4).

## 2. Is ED103TC2 supported?
**Listed, not tested.** README:1368 has ED103TC2 / VB3300-KCD, 1872x1404, 40-pin TTL, adapter 40P-B, and an empty "Tested?" cell. README:1246 says a listed adapter is no guarantee. No report of ED103TC2 on a Glider was found.
- **Adapter:** the Mega Adapter, included in every kit; Crowd Supply names ED103TCx as supported. Its 40-pin J1 (glider/pcb/mega_adapter/adapter.kicad_pcb) matches the panel datasheet pin for pin, with two notes: pin 34 TEST is unconnected although the datasheet says to tie it to VDD, and pin 40 Border is tied to VCOM.
- **Bitstream:** the panel has 16 data lines, so use `fpga-16bit-mono`, not the kits' 8-bit default **[inf]**.
- **Refresh rate:** no official figure for this panel.
  - HDMI/DVI is capped at 165 MP/s (README:1091): 60 Hz fits with the author's tight blanking, not with CVT-RBv2 (169).
  - DisplayPort is capped at 224 MP/s (README:1093), so 85 Hz (243) does not fit.
  - The 133 MP/s limit applies with error diffusion (README:86), which would mean ~49 Hz **[calc]**.
- **Resolution catch:** X x Y must be a multiple of 128 (README:1139). 1872x1404 is not (20533.5); 1872x1400 is, losing 4 lines **[calc]**.
- **Panel limits:** the datasheet allows 85 Hz max, with reference timing 33.33 MHz, 276 clocks x 1421 lines = 84.98 Hz ([ED103TC2 spec](https://files.pine64.org/doc/quartz64/Eink%20P-511-828-V1_ED103TC2%20Formal%20Spec%20V1.0_20190514.pdf) 6.3-6.5). Caster's author ran one at 128 Hz from an i.MX7 (zephray.me/post/archer_bringup_notes), so 60 Hz is not a panel limit.

## 3. Buying, and moving the panel
| Product | Price | Last known availability |
|---|---|---|
| Paper Dev Kit 6" (Glider + Mega Adapter + panel) | $199 | "Limited items in stock" for the project (Oct 2026); a Sept article had the 6" on preorder. Check the page. |
| Paper Dev Kit 13.3", 1600x1200 at 75 Hz | $599 | In stock (Sept 2026 article) |
| Modos Flow 13.3", 3200x2400, 60 Hz (40 Hz on one cable) | $699 mono / $799 colour | Pre-order; new orders quoted for 29 Jan 2027 |
| Bare Glider board | not sold | Modos declined at launch (hackster.io, Aug 2025); no later offer found. KiCad files are public. |

Shipping outside the US is $18, plus import VAT and duty. Sources: crowdsupply.com/modos-tech/modos-paper-monitor and /modos-flow, chiptron.eu (2026-09-09), allesebook.de (2026-12-03).

**Can the E1003 panel move to a Glider? Probably yes [inf], untested.**
- Electrically it is the listed panel and pinout. The E1003 uses a 40-pin FPC connector for it (J8, schematic sheet 6).
- Set VCOM from the panel's own label. Glider's range is -2.67 to -0.01 V (README:1166).
- Watch the cable's contact side. On epdiy the same panel needed a reversing cable (epdiy discussion #359). A wrong orientation puts the high-voltage rails on logic pins.
- Unknown: how the glass is bonded into the E1003 case, and whether its flex reaches the adapter **[unverified]**.
- Touch is on a separate 8-pin connector (J3) and needs its own I2C host.
- Flow is no use here: its board is built around its own 3200x2400 oxide-TFT panel.

**Host.** Glider is a monitor, so something must output video. A Raspberry Pi over HDMI is a stated design target (Crowd Supply, "Comparing the Paper Dev Kit with Flow"). A Chromium kiosk gives "UI as a web app" directly, and update modes and redraws can be set per region over USB HID (README:871; glider/fw/User/usbapp.c:172-175). The ESP32-S3 drops out, and so does battery operation **[inf]**.

## 4. What can be ported
### To an ESP32-S3 with a directly wired panel (not the stock E1003)
**paperboy** (gitlab.com/zephray/paperboy), by Caster's author, on M5PaperS3 (960x540):
- 4-bit state per pixel in internal SRAM, reset on direction change, stop when fully driven, new image every frame (paperboy/main/msg/msg.c:237-251, 377-380). It restarts the count on reversal; it does not do Caster's `total - remaining` step.
- 432x160 state pixels, each row sent 3 times, using ~50% of CPU time by the author's estimate ([write-up](https://www.hackster.io/wenting-zhang/60fps-eink-gameboy-emulator-on-m5papers3-57e4e5)). That is ~29 cycles/px, or ~138,000 state pixels at 60 Hz for one full core, e.g. 480x288 **[calc]**. He calls it not particularly optimised.

**M5GFX `Panel_EPD`**: independent progress per pixel pair with immediate retargeting in fast modes, in Xtensa assembly (M5GFX/.../Panel_EPD.inl:199, 570, 867). State is 2 B/px in PSRAM, so 1872x1404 needs 5.26 MB and at least 33 ms per frame just to read at the 160 MB/s peak: under 30 Hz **[calc]**.

**epdiy / FastEPD** use a global frame counter, not per-pixel state, but can clock this panel size:
- epdiy: 11 MHz, 16-bit (epdiy/src/displays.c:85) gives 22 us lines, ~32 Hz scan **[calc** from lcd_driver.c:695**]**. A user got ED103TC2 working but with poor greys (discussion #359).
- FastEPD: a 1872x1404 TRMNL X entry at 26.67 MHz, 16-bit (FastEPD/src/FastEPD.inl:250-251) gives ~13.5 ms per scan, ~74 Hz, bus time only **[calc]**.

So on such a board: a 60 Hz animated window over a static screen is realistic; full-screen 60 Hz is not **[inf]**.

### To the IT8951 (stock E1003)
| Caster idea | Portable? | How |
|---|---|---|
| Per-pixel counters, early cancel, new image each panel frame | No | The host only sends "refresh rectangle with mode N"; the chip owns frame timing |
| Independent regions | Partly | Non-overlapping rectangles can run at once: LovyanGFX only waits when they intersect (`Panel_IT8951::_set_area`). The number of parallel engines needs checking; the datasheet says "8 programmable LUTs", which may mean modes. |
| Mono first, grey when quiet | Yes | A2/DU while moving, then GL16/GC16 on the settled area |
| Ordered dithering, flip cap, auto-clear | Yes | On the ESP32-S3 or in the web renderer. Prefer Bayer or blue noise: a fixed pattern leaves static areas unchanged between frames **[inf]**. |
| Shorter waveform | Possibly | The waveform sits in SPI flash (0x100000-0x160000 in one firmware layout, github.com/Seagate/it8951) and people have flashed their own .wbf files (epdiy issue #226). Untested on the E1003; an unbalanced waveform can damage the panel. |

**Direct comparison:** an open paperboy merge request (!3) runs the same emulator on the original M5Paper, whose IT8951 drives the same panel size. Its code comments give ~300 ms per 432x480 DU4 refresh (~3 fps) against 57 fps on the S3 version (msg_it8951.c:24). DU4 plus a full wait is the slow way to use the chip, so read 3 fps as a floor, not the IT8951's limit.

## 5. Licences
| Part | Licence |
|---|---|
| Caster gateware | CERN-OHL-P v2 (permissive); simulation code MIT; Xilinx IP separate (caster/README.md) |
| Glider hardware / firmware / README | CERN-OHL-S v2 (reciprocal) / MIT, USB-PD library BSD / public domain (README:1214-1218) |
| Enchanter hardware / firmware | CERN-OHL-S v2 / MIT (enchanter/README.md); its Caster copy keeps OHL-P headers. Modos calls Flow "at least partially closed-source" because some chips need an NDA. |
| paperboy | `msg.c`/`msg.h` carry MIT headers; the repo has no top-level licence |
| M5GFX / FastEPD / epdiy | MIT, with FreeBSD-licensed LovyanGFX parts / Apache-2.0 / LGPL-3.0 |

`msg.c` (MIT) is the easiest code to reuse. Porting `pixel_processing.v` is allowed under OHL-P if notices are kept **[inf, not legal advice]**.

## Open questions
- Does an ED103TC2 run on a Glider at 1872x1400 and 60 Hz? Ask on the author's Discord (link in the Glider README) before buying.
- How is the E1003 panel mounted, and what VCOM is on its label?
- How fast is A2 on the E1003's own waveform, and how many regions run in parallel? This decides how far the stock hardware gets.
