# Fast refresh without an FPGA: the ceiling (2026-12-24)

> **Old research, from December 2026.** Some of it is wrong by now and nobody corrects it. The table in the [README](../../README.md) has what we measured since.

A name with a path, like `FastEPD/src/FastEPD.inl`, is a file in the project of that name, as it was then: [FastEPD](https://github.com/bitbank2/FastEPD), [Paperboy for the M5Paper](https://gitlab.com/hpsaturn/paperboy), [x-e1003-patches](https://github.com/ranse1/esphome-seeedstudio-e1003-patches), [x-it8951](https://github.com/Seagate/it8951), [inkwave](https://github.com/fread-ink/inkwave). What starts with `docs/` or `frameos-realtime.md` was saved from [FrameOS](https://github.com/FrameOS/frameos), [Tesserae](https://github.com/dmellok/tesserae), OpenDisplay and the makers of the chip and the panel. **[calc]** = my arithmetic, **[inf]** = inference, **[unverified]** = not confirmed. Nothing here was run on a screen of ours.

> The "one waveform at a time" limit below holds for the firmware's display command, probably not for the hardware. See [05](../05-it8951-firmware.md).

> The CPU limits for an ESP32 below assume one pixel at a time and are too low. See [06](06-60hz-on-an-esp32.md).

## Bottom line
1. **Stock E1003: about 3 updates/s, proven. About 4 to 7 updates/s in A2 mode, if its ghosting is acceptable. Not 60 Hz, not video.**
2. The limit is the waveform, not SPI. On the E1003 the IT8951 was probed running **one waveform at a time**, whatever the area, so staggering many small regions does not raise the rate.
3. A 60 Hz scan in software is real, but only with the panel wired directly to the MCU. Paperboy does ~57-60 Hz on an ESP32-S3 over 69,120 state pixels, 2.6% of this panel. The E1003 wires the panel to the IT8951, so this needs another board.
4. For a dashboard: DU for feedback, one union rectangle per update, GC16 cleanup when idle, and motion designed for 3 steps/s.

## A. On the IT8951

### Update times
Phase counts are for `ED103TC2M1` at ~24 C from the reMarkable 2's waveform (https://github.com/yobert/swtcon, README). Same panel family, **not the E1003's own waveform file**.

| Mode | E Ink typical, 25 C, 85 Hz | Phases / 85 Hz [calc] | Measured on E1003 |
|---|---|---|---|
| A2 (mode 6) | 120 ms | 10 = 118 ms | 220 ms incl. wake and standby |
| DU (1) | 260 ms | 25 = 294 ms | 330-365 ms told 21 C; 473 ms told 16 C |
| GC16 (2) | 450 ms | 46 = 541 ms | 575-580 ms awake |
| GL16 (3) | 450 ms | 46 = 541 ms | 435-641 ms |
| DU4 (7) | 290 ms | not given | 435-642 ms; usability disputed |

- E Ink column: https://files.waveshare.com/upload/c/c4/E-paper-mode-declaration.pdf, Table 1. M5EPD, M5GFX and ESPHome swap the A2 and DU4 labels; mode 6 is A2 (same PDF, Table 2).
- E1003 DU/GC16: `docs/frameos-realtime.md:947-967,1262-1267`. A2/GL16/DU4: `docs/tesserae_it8951_gray.c:760-790`. GC16 575 ms: `docs/od-check.md:1663`.
- The 10.3in Waveshare HAT agrees: DU 284 ms, GC16 827 ms (GxEPD2_it103_1872x1404.h:36-37, https://github.com/ZinggJM/GxEPD2).

**Sources conflict on A2 for the E1003.** Tesserae: 220 ms, works, but reverted because it "GHOSTS TOO HEAVILY". FrameOS: only INIT, DU and GC16 draw correctly; A2, DU4 and GL16 leave a flat tone. FastEPD uses mode 6 for 1bpp partials (`FastEPD/src/FastEPD.inl:2351`). Likely causes are forced temperature, or feeding greys to a black/white mode **[inf]**. This is the first thing to test.

### Engines, pipelining, overlap
- The status register is 16 bits, "all busy" is 0xFFFF, and per-engine registers are spaced for 16 (`docs/IT8951_I80*.txt:1781-1794`). So 16 engines **[inf]**. The datasheet's "8 programmable LUTs" are waveform tables, not engines.
- **M5Paper:** a new update can start before the last finishes. Overlapping regions corrupt the display (lovyan03, https://github.com/lovyan03/LovyanGFX/issues/85#issuecomment-751304428), and narrow overlapping ones can freeze the chip (`Panel_IT8951.inl`, `_update_raw_area`).
- **E1003:** serialised. A second display command, and even an image load elsewhere, waits on HRDY until the first waveform ends. Four 64x64 areas took 1.36 s, 340 ms apart (`frameos-realtime.md:947-952`). FrameOS uses command 0x0034; whether 0x0037 behaves the same is **[unverified]**.
- So send all dirty rectangles first, then **one** display command over their union. DU only moves changed pixels, so a large box costs nothing extra.
- Put 50 ms after HRDY before the first refresh following a load: without it, 4 of 4 runs drew noise (`docs/od-check.md:1660-1665`). Whether every fast update needs it is **[unverified]**; if so, add 50 ms per frame below.

### SPI and 1bpp
- Max 24 MHz, 12 MHz suggested (datasheet Table 9-4; guide p52). At 20 MHz one E1003 garbled 13/55 full 4bpp loads, 0/31 at 10 MHz (https://github.com/bitbank2/FastEPD/issues/45). Others run 20 MHz fine.
- 1bpp works: load as 8bpp with width/8, set bit 18 of 0x1138, colours in 0x1250 (`FastEPD.inl:2246-2306`). Packed write is register 0x0004 = 1.
- Efficiency is good: a 4bpp frame at 20 MHz takes 543 ms measured against 526 ms computed (`x-e1003-patches/README.md`).

| 1bpp load [calc: w x h / clock] | 10 MHz | 20 MHz | 24 MHz |
|---|---|---|---|
| Full, 328,536 B | 263 ms | 131 ms | 110 ms |
| 624x468 (1/9 of screen) | 29 ms | 15 ms | 12 ms |
| 256x256 | 6.6 ms | 3.3 ms | 2.7 ms |

### Custom waveform, firmware, USB
- The IT8951's flash (U24, 4 MB) has test pads TP28-TP34 ([01](../01-hardware.md)). Seagate's GPL tool reads, erases and writes it over USB and gives a layout with the waveform at 0x100000-0x160000, for its own 800x600 firmware (`x-it8951/README.md`). The E1003 layout is **[unverified]**.
- Waveform tools exist: `inkwave`, Glider `utils/`, and WaveHack, which has IT8951 dumps. I found nobody running a custom waveform on an E1003.
- A 5-phase A2 would take 5/85 = 59 ms **[calc]**, at lower contrast, and would still be serialised. Brick risk: dump U24 first.
- **Cheaper lever:** the forced temperature (command 0x0040) picks the waveform table. 16 to 21 C cut DU from 473 to ~350 ms. Going higher should shorten it further and under-drive the ink **[inf]**.
- USB is on TP26/TP27 only and needs a high-speed host, so not the ESP32-S3. ITE claims 30 MB/s: a 1bpp frame in 11 ms **[calc]**. That removes the upload, not the waveform.

### Measured frame rates elsewhere
| Project | Result |
|---|---|
| Waveshare GIF demo, frames preloaded in IT8951 RAM | ~7 fps, called the limit (https://www.waveshare.com/wiki/10.3inch_e-Paper_HAT) |
| it8951-video, USB, 1bpp, A2, 1856x1392 | ~5 fps (https://github.com/adzialocha/it8951-video) |
| Paperboy port, M5Paper, 432x480, mode 6 | ~3 fps (`paperboy-hps/main/msg/msg_it8951.c`, header) |
| FrameOS, E1003, finger strokes, DU | one per 350-380 ms = 2.6-2.9 fps |

The Adafruit headline that Paperboy gives 60 FPS on the old M5Paper is wrong: the game runs at 60, the panel at ~3.

## B. Bypassing the IT8951 (ESP32-S3 drives the panel)
Needs different hardware: an epdiy v7 board (`epd_board_v7_103.c`) or a TRMNL X, an ESP32-S3 with a 16-bit 1872x1404 panel (`FastEPD.inl:250`). epdiy users report ED103TC2 runs, with weak greys (https://github.com/vroland/epdiy/discussions/359).

**Bus clock is not the limit.** The panel takes 8 px per clock, 60 MHz max, and is rated 85 Hz max (ED103TC2 spec 6.3-6.5, `docs/ed103tc2.txt`).
- 60 Hz with the datasheet's blanking: 276 x 1421 x 60 = 23.5 MHz **[calc]**. FastEPD already runs TRMNL X at 26.67 MHz.
- epdiy's default 11 MHz: 22 us x ~1409 lines = 31 ms = 32 scans/s **[calc]**. Its wiki lowers 20 to 10 MHz when rendering cannot keep up.

**A scan is not a frame.** A pixel needs ~100 ms of drive, so there are two designs:

1. **Whole image, then wait (epdiy, FastEPD).** FastEPD uses 4 passes plus a neutral one, "about 32ms" each: ~160 ms, ~6 fps **[calc]** (`FastEPD.inl:1756,3730`). Its docs say under 200 ms. Shorter drive trades contrast for speed; Caster's author puts this film class at ~15 fps (https://www.hackster.io/wenting-zhang/60fps-eink-gameboy-emulator-on-m5papers3-57e4e5).
2. **State per pixel, new image every scan (Paperboy).** Motion is sampled at 60 Hz. The costs are CPU and memory:
   - CPU: 50% of one core for 69,120 px at 60 Hz = 29 cycles/px **[calc]**. One full core gives 138,000 px (371x371), two give 276,000 (525x525). Paperboy also repeats each line 3 times, tripling the area covered.
   - PSRAM, full screen: at 84 MB/s read and 49 MB/s write ([02](02-modos.md)), 4-bit state caps at 22 Hz and 2-bit at 40 Hz **[calc]**, before any CPU limit.
   - Full screen needs 158 Mpx/s = 3 cycles/px over both cores **[calc]**, so 60 Hz full-screen is out. SIMD could enlarge the window; FastEPD's vector version is ARM only (`FastEPD.cpp:109`).

A Linux SoC gets further with no FPGA: the reMarkable 2 scans this panel family from software every 11.9 ms, 84 Hz (https://github.com/Salakar/pluto, docs/rm2-wbf-decoder.md).

## C. Motion that looks smooth
**On the stock E1003**
- Animate by steps, not frames: 3-4 states over ~1 s. Progress bars, wipes and page reveals work. Scrolling and easing do not.
- Only change pixels in one direction per step where possible (grow a bar, reveal a tile). Moving objects leave a trail for one waveform **[inf]**.
- Start rendering so the picture is ready as the waveform ends. FrameOS does this and holds the render 100-185 ms for fresher input.
- Keep the controller awake: the first waveform after standby took 898 ms instead of 580 (`frameos-realtime.md:1321`).
- Use ordered (Bayer) or blue-noise dither fixed to the screen. Error diffusion changes far from the motion, so more pixels flip and ghost **[inf]**.

**Ghosting and panel risk**
- Enter and leave A2 through a white image (E Ink PDF, Figures 1-2). FrameOS does a full refresh after 20 partials, or 120 while someone is tapping.
- An E Ink patent treats drive as balanced if the imbalance stays under 90 V·s over at least 60 s (https://patents.google.com/patent/US10535312B2/en). One A2 transition is 15 V x 0.118 s = 1.8 V·s, so about 51 unbalanced pushes in the same direction **[calc]**. Alternating black and white cancels if the waveform is symmetric.
- Stock waveforms are the safe path. Hand-made ones (FastEPD, Paperboy, a custom A2) make balance your job. The panel spec guarantees its figures only with E Ink's waveform.
- One endurance test ran 2.16M frames on a small panel: ghosting that cleared, no permanent damage found (https://hackaday.com/2026/10/28/does-running-an-e-paper-display-at-30-fps-destroy-it/). One sample, different panel.
- Power: 380 mW typical, 5.5 W max with an inverting 1-pixel checkerboard (spec 6.2). Full-screen dithered video sits towards the bad end **[inf]**.

## Summary table
IT8951 rows marked [calc] use waveform + 1bpp load at 10 MHz + 14 ms of command overhead (GxEPD2's timings: 6.05 + 4 x 1.92 ms). Latency is from pixels ready to fully drawn.

| Scenario | Region | fps | Latency | Basis |
|---|---|---|---|---|
| E1003, DU, real use | stroke tiles | 2.6-2.9 | ~350-380 ms | measured, FrameOS |
| E1003, DU | 256x256 | 2.8 | 361 ms | [calc], 340 ms DU |
| E1003, DU | full, 1bpp | 1.6 | 617 ms | [calc] |
| E1003, A2 as measured | 320x44 | ~4.5 | 220 ms | measured, Tesserae; heavy ghosting |
| E1003, A2 best case | 256x256 | 7.2 | 139 ms | [calc], 118 ms waveform [unverified] |
| E1003, A2 best case | 624x468 | 6.2 | 161 ms | [calc], same caveat |
| E1003, A2 best case | full, 1bpp | 2.5 (3.8 at 20 MHz) | 395 ms (263) | [calc], same caveat |
| E1003, GC16 grey, page preloaded | full | ~1.2 | 825-873 ms | measured, x-e1003-patches |
| IT8951 HAT, preloaded, A2 | GIF area | ~7 | not given | Waveshare |
| Direct S3, whole-image passes | full | ~6 | ~160-200 ms | [calc] from FastEPD comments |
| Direct S3, per-pixel state | 432x480 | 57-60 | starts in <=17 ms, settles in ~70-100 ms | Paperboy on M5PaperS3 |
| Direct S3, per-pixel state | ~371x371 per core | 60 | same | [calc] |
| Direct S3, per-pixel state | full | <=22, or <=40 with 2-bit state | same | [calc], PSRAM only |

## Test first on the real unit (no hardware changes)
1. Log the LUT version. Others saw firmware `Seeed_v.0.1` and LUT `M392T`, not Waveshare's `M841`.
2. With the controller awake, 1bpp and pure black/white, time modes 1, 4 and 6 on 256x256 by polling 0x1224. Repeat at forced 16, 21, 25, 30 and 35 C, and photograph the ghosting.
3. Send two far-apart regions with 0x0037 to confirm serialisation.
4. Sweep SPI from 10 to 24 MHz with memory readback.

If A2 is unusable in test 2, the stock ceiling is ~3 updates/s.
