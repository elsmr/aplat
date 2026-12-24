# Ghosting, and what the E1003's own waveforms do

Read from this unit's IT8951 flash and from the Caster, Glider and Enchanter sources. What ran on the device is marked as such.

## Backing up the IT8951's flash

- Command 0x004A copies a block of the 4 MB flash to the chip's memory at `0x65DD48`, then sends it over SPI. The SPI answer drops and repeats bytes, so read the copy with the memory commands instead (`firmware/src/bin/inspect.rs`).
- It cannot write. In this firmware the command only calls the function that sends flash opcode 0x03, read (`0xa364`). Writing (0x02) and erasing (0xD8, 0x20) are other functions.
- **Commands that do write the flash: 0x0039 with the "store" option, 0x009C and 0x009D.** The driver sends 0x0039 only with 0, which reads, and does not have the other two.

## The waveforms

The table directory is at flash offset `0xCE7C0`: 29 temperature bands of 3 modes, each an address and a size. One scan is 64 bytes: 2 bits for each of 16 old and 16 new greys. 1 pushes to black, 2 to white, 0 does nothing.

Band 15 has 112, 26 and 47 scans, the same as measured on the device at the 22 C setting.

| DU | Pushes |
|---|---|
| Black to white | 24 white |
| White to black | 24 black |
| Black to black, white to white | none |

Bands 16 to 21 have shorter DU, down to 11 pushes, because warm ink moves faster. Band 15 is 21 to 24 C, 16 starts at 24, 17 at 27, 18 at 30, 19 at 33, 20 at 38 and 21 at 43 (table in memory at `0x34710`).

## Why our video ghosts

1. **Unfinished pixels.** The video stops after 5 to 14 of 24 pushes. The chip then records the pixel as done. If the pixel does not change in the next frame, it gets no push and stays grey.
2. **Charge left behind.** A push leaves a voltage that fades over up to about 10 minutes and shifts later changes ([E Ink patent](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/9564088)). Balanced pushes keep it small.

Caster does not have the first problem: every pixel gets all its frames unless it changes direction, and then it is driven back for as long as it was driven (`pixel_processing.v`, `pixel_framecnt_2w`).

## What else Modos does

- Counts changed pixels and clears the screen after 30, 100 or 500 million (`enchanter/.../ui.c:995`).
- Switches to grey only after 60 quiet frames (`caster.v`, `AUTOLUT_QUIET_FRAMES`).
- Goes through white when a region changes mode (`defines.vh`, `OP_EXT_SETMODE`). E Ink advises the same before and after fast updates.

## Our own waveform (runs on the device)

The engines read their table from the chip's memory, at the address in register `0x1110`: `0xD4318` on this unit. The firmware keeps only the table of the current mode there and clears the rest of that 256 KB buffer when it changes mode. Our table goes 64 KB further on, and the register then points to it. No flash is written, the chip's own table stays intact, and a power cycle undoes everything.

In our table a level means how far a pixel is from black: 2 pushes per level, 24 at most. Drawing all 16 levels in one update gives a grey ramp without a flash.

Video uses steps of 6 pushes (`it8951/src/steps.rs`, `firmware/src/stepped.rs`):

- The ESP32 keeps the progress of every pixel, 0 to 4 steps from black.
- Each update moves a pixel one step towards its newest colour, so it can turn back halfway. A pixel that stops changing still gets all its steps.
- Any path that returns to the same level has as many pushes to black as to white. A test checks this.
- Each update has one scan more than pushes, so that no voltage stays on the pixels. The chip's own tables end the same way.

| Same 640x360 clip | Rate | Judged by eye |
|---|---|---|
| Stock table, cut off after 14 scans | 5.9 fps | |
| Steps | 8.7 fps | clearly better picture, smoother, fewer traces but not none |

## Next ideas

1. **More speed.** 7 scans allow about 12 updates/s. Sending is the limit: a frame in which everything changes takes about 120 ms (45 bands of 2.7 ms in the trace) at 4 bits per pixel and 10 MHz. Options: send only changed tiles, 2 bits per pixel, or a faster SPI clock after checking it for errors.
2. **The traces that are left.** Possible causes: charge in the ink, or white pixels that need slightly more than 24 pushes. Try a balanced black and white pulse for the pixels that changed most.
3. **Clean up by itself**, as Modos does: count changes per tile and refresh a tile once the picture is still.
4. **Greys when still:** the ramp shows that greys work without a flash, so a paused video or a photo could go from black and white to greys.
