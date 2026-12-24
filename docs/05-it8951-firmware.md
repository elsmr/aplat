# What the IT8951 firmware really does

I disassembled four IT8951 flash dumps (OpenRISC, loaded at flash offset 0x400): M5Paper and three Waveshare panels, from [WaveHack](https://github.com/Hanley-Yao/WaveHack). None is the E1003's own firmware (`Seeed_v.0.1`), so everything here is a lead until it runs on the device. Addresses are from the M5Paper dump.

## Why the E1003 looks limited to one waveform at a time

- `DPY_AREA` (0x0034) starts the update, then loops on `LUTAFSR` (0x1224) until every engine is idle (`021da0`-`021dac`). Until then the chip answers nothing. The same loop is in all four dumps.
- `DPY_BUF_AREA` (0x0037) has no such loop. M5Paper runs overlapping updates this way.
- The E1003's firmware ignores 0x0037, according to ESPHome (`it8951.cpp:150`). So drivers use 0x0034 and get one at a time, about 340 ms apart in DU.

So the limit is probably this firmware loop, not the display hardware.

## A way around it

The hardware has 16 engines (`01d088` picks a free one out of 16). To start an update, the firmware only writes registers (`01c414`-`01c650`). A host can write registers with `REG_WR` (0x0011), and ITE's guide documents all of these except the last one:

| Register | Value |
|---|---|
| 0x1000 + 4n | height << 16, width |
| 0x1040 + 4n | y << 16, x |
| 0x1080 + 4n | image buffer address |
| 0x10C0 + 4n | (frames - 1) << 8, mode |
| 0x1114 + 2n | bit 0 = 1: engine active |
| 0x1270 (undocumented) | engine number n |
| 0x1134 | bit 0 = 1: start |

If this works on the E1003, the ESP32 gets two things no E1003 project has:

1. **Up to 16 updates in flight.** At about 118 ms each in A2, that is roughly 135 region starts per second, or two per frame at 60 fps.
2. **The number of frames per update**, so shorter pulses without a new waveform.

Conditions: panel power stays on (0x0038 with 1), and the mode is already loaded. Changing mode waits for all engines (`007660` calls `01cf6c`), so stay in one mode while moving.

Limits that stay:
- A pixel cannot change target while its region is running, so it changes at most about 8 times a second. Caster can reverse mid-way.
- Regions must not overlap one that is still running. On M5Paper that corrupts the image and can hang the chip.
- SPI at 10 MHz carries about 167,000 changed pixels per 60 Hz frame at 1 bit, an area of about 400x400.

So smooth: growing bars, wipes, page reveals, drawing, solid shapes that are wider than they move in 118 ms. Not smooth: scrolling text, and video beyond about 8 fps.

## Patching the firmware in RAM

The firmware runs from address 0 of the IT8951's SDRAM: it switches to internal SRAM only around sleep and then logs "Switch Back DRAM" (`004bd4`, `004d18`). The image buffers are in the same address space, and the ESP32 can read and write those over SPI. So it can probably also read the running firmware, and change it, for example by replacing the loop at `021dac` with a no-op. A power cycle undoes it.

Not proven: that SPI access reaches address 0, and that the instruction cache picks up a change.

## Also useful

- **Reading its flash over SPI:** command 0x004A, `RW_SPI_FLASH`, is in all four dumps. If the E1003 has it, the ESP32 can dump that firmware without soldering. Arguments: option, address high, address low, size high, size low. The code uses only the low half of the size.
- **What is on the glass:** a project running on a real E1003 found the buffer with the current screen content at about `0x15A3B8`, the image buffer at `0x3DBE78`, and wrote both over SPI (OpenDisplay notes, 2026-11-28).

## Caster, from the source

- State is 16 bits per pixel. In mono mode, a pixel that changes direction halfway gets `total - remaining + 1` frames back (`pixel_processing.v`, `pixel_framecnt_2w`).
- Glider drives 9 frames. Flow drives 6 at 60 Hz with 24 V, or 4 at 40 Hz with 15 V (`enchanter/firmware/ap/app_component/src/caster.c`).
- Paperboy, by the same author on an ESP32-S3, drives 4 scans and restarts the count on every change (`paperboy/main/msg/msg.c`).
- All three need the panel's own data lines. On the E1003 only the IT8951 has those.

## Test on the device, in this order

1. Read SDRAM from address 0 (commands 0x12, 0x13), or the flash with 0x004A, and disassemble it: does 0x0034 have the loop, what happened to 0x0037?
2. Power on, then start one 64x64 A2 update through the registers.
3. Start four apart from each other, 16 ms apart. Success: together they take about 170 ms, not 4 times one update.
4. Lower the frame count and look at contrast and ghosting.
