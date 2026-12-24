# Ghosting, and what the E1003's own waveforms do

Read from this unit's IT8951 flash and from the Caster, Glider and Enchanter sources. Everything under "Ideas" is untested.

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

Bands 16 to 21 have shorter DU, down to 11 pushes, because warm ink moves faster. The temperature limits of the bands are not decoded yet.

## Why our video ghosts

1. **Unfinished pixels.** The video stops after 5 to 14 of 24 pushes. The chip then records the pixel as done. If the pixel does not change in the next frame, it gets no push and stays grey.
2. **Charge left behind.** A push leaves a voltage that fades over up to about 10 minutes and shifts later changes ([E Ink patent](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/9564088)). Balanced pushes keep it small.

Caster does not have the first problem: every pixel gets all its frames unless it changes direction, and then it is driven back for as long as it was driven (`pixel_processing.v`, `pixel_framecnt_2w`).

## What else Modos does

- Counts changed pixels and clears the screen after 30, 100 or 500 million (`enchanter/.../ui.c:995`).
- Switches to grey only after 60 quiet frames (`caster.v`, `AUTOLUT_QUIET_FRAMES`).
- Goes through white when a region changes mode (`defines.vh`, `OP_EXT_SETMODE`). E Ink advises the same before and after fast updates.

## Ideas, in order

1. **Finish still pixels.** Track on the ESP32 how many pushes each pixel got, and give the rest to those that stopped changing. Needs a way to make the chip push a pixel it thinks is done, for example by changing its record of the old image (at about `0x15A3B8`, not confirmed on this unit).
2. **Balanced cleanup** after a video: white, then the picture in GC16.
3. **Grey levels as progress.** The table looks up 16 old and 16 new levels. With our own table in the chip's RAM, a level could mean "this many pushes from black". Each short update then moves every pixel one step towards its target. No pixel is left unfinished, a pixel can turn back halfway, and the pushes always balance. That is Caster's method on the IT8951, in steps of a few scans. Cost: several bits per pixel over SPI instead of one.

The firmware keeps an expanded table in a 256 KB buffer (pointer at `0x33D90`). Not proven: that the engines read it from there and that changing it takes effect. A power cycle would undo it.
