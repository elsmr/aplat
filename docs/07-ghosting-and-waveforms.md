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

### Following the temperature

The live page has its own table for the temperature of the room (`firmware/src/panel.rs`). The number of pushes is that of DU in the chip's flash:

| From °C | 0 | 3 | 6 | 9 | 12 | 15 | 18 | 21 | 24 | 27 | 30 | 33 | 38 | 43 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Pushes | 72 | 64 | 56 | 49 | 42 | 36 | 30 | 24 | 21 | 18 | 16 | 14 | 12 | 11 |

- An engine is told how many scans it makes: the pushes and two of rest. Only telling the chip another temperature would cut its longer table for a cold room short. So the chip hears the temperature once, before the cleaning at the start.
- The pushes change only while no engine runs, and only half a degree outside their band.
- A pixel that turns black in one band and white in another gets a few pushes more one way. The chip's own tables have the same.
- The sensor is an SHT40 in the case. How much warmer it is than the glass is not measured yet.

## Why our video ghosts

1. **Unfinished pixels.** The video stops after 5 to 14 of 24 pushes. The chip then records the pixel as done. If the pixel does not change in the next frame, it gets no push and stays grey.
2. **Charge left behind.** A push leaves a voltage that fades over up to about 10 minutes and shifts later changes ([E Ink patent](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/9564088)). Balanced pushes keep it small.

Caster does not have the first problem: every pixel gets all its frames unless it changes direction, and then it is driven back for as long as it was driven (`pixel_processing.v`, `pixel_framecnt_2w`).

## What else Modos does

- Counts changed pixels and clears the screen after 30, 100 or 500 million (`enchanter/.../ui.c:995`).
- Switches to grey only after 60 quiet frames (`caster.v`, `AUTOLUT_QUIET_FRAMES`).
- Goes through white when a region changes mode (`defines.vh`, `OP_EXT_SETMODE`). E Ink advises the same before and after fast updates.

## Photos in grey on the live page (built, not yet seen on the glass)

A photo comes as dots. One second after its last change it turns grey, and back before anything else is loaded or shown there. All in the table of every day (`it8951/src/photo.rs`), so nothing beside it waits for another table.

| Pass | Levels for 0 and 1 | Pushes at 22 °C |
|---|---|---|
| Middle | moved, stayed | 4 away from black or white, for what becomes grey |
| Greys | dark, light | 2 back to black, or 2 on to white |

- So dark is 2 from black or 6 from white, and light 6 from black or 2 from white, as judged by eye below. In other bands it is the same part of the full pushes.
- After a pass the chip knows one bit of each pixel. The way back needs the pictures that made it, so the screen itself keeps all of its orders away from a grey photo until its dots are back (`it8951/src/changes.rs`). A test sends thousands of orders at random moments and finds every pixel at black or white with nothing left over.
- An engine reads the levels of 0 and 1 in its first scan, so a start with other levels waits 12 ms after the last one.
- Not known: how even dark and light are when they come from different sides, and whether many times there and back leaves a trace. The server leaves a photo in dots when something small in it changed three times in an hour.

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
| Steps, pixels sent at 10 MHz | 8.7 fps | clearly better picture, smoother, fewer traces but not none |
| Steps, pixels sent at 20 MHz | 11.7 fps | |
| Same, without the rest scan | 13.3 fps | preferred over 11.7 |

Sending at 20 MHz had no errors in 1.4 MB. Answers must be read at 10 MHz or slower, or the chip hangs at startup. Later 40 MHz also had no errors in 4.6 MB, which takes 39 instead of 62 ms per 640x360 picture and is in use now. The chip is rated for 24 MHz, so this needs a longer test.

## Traces on white (judged by eye)

- Pixels that were just driven white are lighter than paper that was left alone. Flipping them 15 times instead of once, or 28 or 32 pushes instead of 24, made no visible difference.
- So a changed pixel needs a small balanced pulse to match the rest:

| Pulse on the changed pixels | Result |
|---|---|
| None | lighter |
| 1 black, 1 white, twice | barely visible in a test pattern, no flash; after a video a very faint dark box and some traces |
| 2 to 6 black, then as many white | darker |
| 10 black, 10 white | invisible in a test pattern; after a video a barely visible light box, no picture, but a clear dark flash |
| 10 and 10, every other pixel 10 scans later | darker, and it flashes |

The video now uses the short pulse as soon as the picture is still. On the last frame itself, the long pulse made no visible difference.

## White that gets grey

After a day of use the page was grey and its margin, which is never pushed, still white. On 27 December `firmware/src/bin/traces.rs` did many changes in six minutes on twelve patches, at 21.5 °C. All ended white, next to paper that nobody touched. One person looked once, some minutes later, without knowing what each patch was.

| Treatment of small numbers that change | Times | Looks |
|---|---|---|
| None | 0 | like the paper |
| **Only what changes** | **600** | **like the paper** |
| Refresh, 8 pushes away and 8 back, after each change | 50 | like the paper |
| | 200 | slightly dark box |
| | 600 | dark box, darker numbers |
| The same, then a flash | 200 | like the paper |
| | 600 | slightly dark box |
| The same with 3.5 s between changes | 50 | not mentioned |
| All the way and back, after each change | 200 | slightly light box |
| 1 away and 1 back, twice, after each change | 600 | by far the darkest, light numbers |
| 8 away and 8 back, only for what became white | 400 | dark numbers |
| 1 away and 1 back, twice, only for what became white | 600 | light numbers |

- **Our refresh made the grey.** It gets worse with each time, and it ran after every change of the clock. The rule now: every change moves only what changes, also a page turn. Seen on the wall on 27 December: with a refresh the old page stayed visible, inverted, and without one the ghosting was gone. The flash at night stays.
- **Going away for less is worse.** So the reason is not only that 8 pushes back are too few for white. E Ink saw it too: small balanced pushes on white cost more than 3 L* after 24 updates at 45 °C ([US 2016/0133196](https://patents.google.com/patent/US20160133196A1/en)).
- **One flash is not always enough** after very many refreshes.
- **Also the chip does it all the way or not at all.** For white that stays white DU does nothing, and GC16 goes all the way to black and back. There is no mode like GL16 in this chip.

Not known:

- What the empty battery added on 26 December. The supply chip of the panel, TPS651851, is made for 3.0 V or more and typically cuts off at 2.9 V ([TI](https://www.ti.com/lit/ds/symlink/tps65185.pdf)). The battery went down to 2.33 V.
- Why all the paper looked a bit more grainy after the test. The patch that was never pushed looked like the paper, so it is not the treatments. The flash at the start, six minutes of scanning with a common voltage that may not fit this glass, and the supply are all possible.

## Tricks under test

Each one is compared with everything approved so far (`firmware/src/bin/compare.rs`), then kept, dropped or changed. Kept ones stay on together.

| Trick | Status |
|---|---|
| Our waveform in steps, short cleaning pulse | kept |
| Look-ahead | kept: fewer traces, 15% fewer pixel moves |
| Greys in video | kept: much less grain, traces as before, 11.7 instead of 11.8 fps; at gamma 1.5 |
| Preventing traces: pulse only after a long way from black, greys only made from black, or no pulse | dropped: traces look alike and are minimal, and greys only from black look bad while playing |
| Still greys without a flash (`it8951/src/still.rs`) | kept: made from black, far less grainy than made from white; brightness being tuned |
| Slider, switch and button by touch | kept |
| Our waveform on all 16 engines | kept: a full-contrast wipe of 800x480 in 16-pixel strips at 50 strips per second; 16 engines with 26 scans each cannot start more |
| Two-stage cleaning, the long pulse as a shimmer in 8 scattered groups | dropped: annoying, and the trace is no better |
| Shorter steps, 4 pushes instead of 6 | kept: better video, 16.3 instead of 12.8 fps, and dragging feels at least as good |
| Following the temperature | built, not yet tried on the device, see above |

### How fast the ink responds (judged by eye)

| Looks like dots that are | Pushes from white | Pushes from black |
|---|---|---|
| 75 percent white | 2, not a close match | 6 |
| 50 percent white | 3 | 3 |
| 25 percent white | 5 | 2 |

So the first pushes do most of the visible work, and a pixel can look black long before it has had all 24. Such a pixel must still get the rest: a plan that skipped them left a big trace. Greys made from white are grainier than greys made from black.
