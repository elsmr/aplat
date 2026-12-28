# Trying the driver on the device

**Nothing here has run on the device yet.** Unit tests prove that every way there and back is balanced in every band of temperature (`it8951/tests/panel.rs`), and all programs build. The rest needs the glass.

Needs a yes from the owner, because each program replaces the one on the wall for a while. In bash, in `firmware/`, with the screen on USB and no other program on its port. Times are estimates and include installing.

| | Test | Time | Someone has to look |
|---|---|---|---|
| 1 | Crash and hang | 2 to 3 min | no |
| 3 | Pushes in a cool room | 1 min, after an hour below 20 °C | **look 1**, 1 min |
| 4 | The live page | 10 min | a glance |
| 5 | Flash of half a page | 10 s, after a normal day | **look 2**, 1 min |
| 6 | The first night | read the log in the morning | no |
| 7 | Clicks | 5 min | **listen**, 2 min |
| 8 | Photos in grey | 10 min | **look 3**, 3 min |

Stop when a test does something else than what is written here, above all when the screen stays on after test 1.

## 1. Crash and hang

`./run crash 180`. The program fails in four ways, one after each restart, and shows the number of the test. Each start flashes the whole screen, and the pause before it doubles.

| Number on the screen | What it does | Line after the restart | Then waits |
|---|---|---|---|
| 1 | panics | `restarted after` less than 2000 ms, by `CoreSw` | 4 s |
| 2 | reads where no memory is | the same | 8 s |
| 3 | hangs | 5000 to 7000 ms, by `CoreRtcWdt` | 16 s |
| 4 | asks the display chip for ever | the same | 32 s |
| 5 | nothing, takes the voltage off | `OK` and `DONE` | |

Good: four lines `RESULT test N: restarted after ... ms, supplies off: true`, then `DONE`. Bad:

- `supplies off: false`: the pins do not fall by themselves. Unplug USB and leave the program off.
- No restart after 3 or 4: the watchdog does not work. Unplug USB.
- A time of thousands of millions: the clock did not go on over the restart. The restart itself is fine.
- `FAILED`: the display chip did not answer. The test says nothing about crashes.

What it does not show:

- `supplies off` reads the two pins that switch the supplies, at the next start. That the voltage on the panel is gone needs a meter.
- It uses one core and no Wi-Fi. A hang of the display part of `screen` is caught by the same watchdog, but this has not been tried.
- Until now `run` stopped at the first crash and never got to test 2. It goes on to `DONE` now, only for `crash`.

## 2. Plain change and refresh at once

Gone. The screen has no refresh any more: it made white grey, and page turns look better without it, see [07](07-ghosting-and-waveforms.md).

## 3. Pushes in a cool room: look 1

Put the screen in a room below 20 °C for an hour, then `./run cold`. The first `RESULT` says what the sensor measures and how many pushes each half gets. From 21 to 24 °C it has nothing to compare and says so.

Both halves show the same three pictures: a chessboard, stripes, then white above and black below. The left half has the 24 pushes of today, the right half the number for this temperature.

> **For the owner:** which half has fewer grey traces in the white, and which black is blacker? Left, right, or no difference?

- Right: keep it.
- No difference: keep the numbers, but they are not worth more work.
- Left: the sensor is probably warmer or colder than the glass, or the numbers do not fit. Set all bands in `firmware/src/panel.rs` to 24 and 8 until we know.

## 4. The live page

`BOOTLOADER=bootloader.bin ./run screen` if that bootloader is on it, else `./run screen`, see [08](08-safe-updates.md).

1. The log has a line like `Some(22.4) C: Pushes { full: 24, away: 8 }`. `None C` means that the sensor does not answer; the page then works as at 22 °C.
2. Use the page for some minutes. It has to look as before: plain changes now follow our own table instead of the chip's, with the same pushes.
3. `curl -s -o /dev/null -D - http://127.0.0.1:4180/screens/<id>/chip.png` says `x-different-pixels: 0`. This proves the memory of the chip, not the glass.
4. Leave it alone for a minute, then touch it. The page has to react at once and completely: the tables are written again when the voltage comes back.
5. **How much the device warms its own sensor.** Put another thermometer next to the screen, not above it. After at least three hours of normal use compare it with `air` in `GET /api/screens`, twice, some hours apart. How much the screen is too high goes into `tooWarm`: `curl -d '{"tooWarm": 1.5}' http://127.0.0.1:4180/api/screens/<id>`. It corrects the humidity too. Again after it hangs somewhere else, or gets a battery that charges. **In a closed recess in the wall** it measures the recess: if the two differences are more than half a degree apart, no number makes it right. Then leave `tooWarm` out, and it stays "Device temperature".

Two things nobody can try here without breaking something on purpose:

- An area with a wrong start gives `refused, because it starts between two multiples of 32` in the log of the screen. It is not drawn. The server gets no answer, says after 15 s that the screen is not done, and connects again.
- Another band while the page is in use happens only when the temperature really changes. The log then has a line with the new pushes, and the page goes on.

## 5. Flash of half a page: look 2

After a normal day, on the computer of the server:

```sh
curl -X POST -d left http://127.0.0.1:4180/screens/<id>/flash
```

The left half goes to black, to white and back, in about a second.

> **For the owner:** can you see which half was cleaned?

- Yes: keep the flash at night.
- No: put `"deepClean": false` at the screen in `screens.json`, and ask again after a week.

## 6. The first night

Between three and five, at the first quiet moment, the server orders the flash. In the morning its log has `Cleaned for the night` exactly once for each screen. It is missing when someone touched the screen all the time, when the screen was away, or when it already flashed after midnight because the screen or the server started again.

## 7. Clicks

`./run click`. It shows the numbers 1 to 6 and plays each click three times, half a minute in all. Then every tap on the glass clicks. The left and right button choose another number, the green one plays the bell and the timer. Hang it on the wall first: that changes the sound more than the number does.

> **For the owner:** which number is pleasant when you tap ten times, or none?

`curl -d '{"click": 3}' http://127.0.0.1:4180/api/screens/<id>` chooses it, 0 is none. Then look at three things:

- The log of the program ends its lines with `failures of the touch controller`. That has to stay 0.
- With the live page: tap while the page changes. `chip.png` still says `x-different-pixels: 0`.
- Swipe with two fingers, drag a slider, lay a hand on it: no click.

## 8. Photos in grey: look 3

With `screen` and a server that speaks version 7 of the protocol. Stop at the first step that goes wrong.

1. **A page without a photo**, some minutes: everything as before, and as quick.
2. **A page with one photo.** It comes in dots and turns grey a second later. Is it one soft change, without a flash? From where you stand: better than dots, too dark, too light?
3. **Close by:** spots or grain in an even part means that dark or light from black is not the same as from white. Then the pushes in `firmware/src/panel.rs` have to change.
4. **A slider beside the photo**, up and down for ten seconds. It is as quick as without a photo, and the photo stays grey.
5. **Something in the photo changes**, or a message covers it: dots first, then the change. No part of the photo may stay behind.
6. `chip.png` says `x-different-pixels: 0`, as in test 4. It shows only the dots.
7. **There and back twenty times**, by turning the page. Then a white page: is the place of the photo to be seen? And after a flash?
8. **Without the server** for a minute: the photo stays grey, the notice comes over it, and with the server all is as before.
