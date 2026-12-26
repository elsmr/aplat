# Trying the driver on the device

**Nothing here has run on the device yet.** Unit tests prove that every way there and back is balanced in every band of temperature (`it8951/tests/panel.rs`), and all programs build. The rest needs the glass.

Needs a yes from the owner, because each program replaces the one on the wall for a while. In bash, in `firmware/`, with the screen on USB and no other program on its port. Times are estimates and include installing.

| | Test | Time | Someone has to look |
|---|---|---|---|
| 1 | Crash and hang | 2 to 3 min | no |
| 2 | Plain change and refresh at once | 1 min | no |
| 3 | Pushes in a cool room | 1 min, after an hour below 20 °C | **look 1**, 1 min |
| 4 | The live page | 10 min | a glance |
| 5 | Flash of half a page | 10 s, after a normal day | **look 2**, 1 min |
| 6 | The first night | read the log in the morning | no |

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

`./run mixed`. **Do this before `screen`, because it decides about the last commit of this branch.** That commit puts both into one waveform table, so that a tap does not wait for a refresh. It rests on a guess: an engine of the display chip reads the levels for black and white (register 0x1250) only when it starts.

The program starts a refresh, changes the register after 0 to 100 ms, starts a plain change next to it, and reads from the chip what each one drew.

| `RESULT` lines | Meaning |
|---|---|
| 0 wrong rows for every time | the guess is right, keep the last commit |
| wrong rows of the refresh only for 0 to 12 ms | the engine reads it during its first scan. Leave the last commit out |
| wrong rows of the refresh also for 25 ms | the guess is wrong. Leave the last commit out |
| wrong rows of the plain change | the test itself is wrong, see below |

If the plain change is wrong too, the record is not where we think: compare the bytes in the line `record`. They should be 16 pixels `ee`, 16 pixels `11` for the refresh, and `ff` and `00` for the plain change. Then the test says nothing, and the last commit stays out.

`engines 0b11` says that both really ran at the same time. With `0b10` the refresh was already done, and that line proves nothing.

To leave the commit out: `git revert <last commit>`, or merge the one before it. Without it a tap waits for a running refresh, at most 0.3 s at 22 °C, as today.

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
5. With the last commit: change something, wait two seconds until the refresh starts, and tap elsewhere. The tap no longer waits.
6. Compare the temperature of the first line with a thermometer in the room, once after an hour without power and once after a day of use. The difference between the two is how much the device warms its own sensor.

Two things nobody can try here without breaking something on purpose:

- An area with a wrong start gives `refused, because it starts between two multiples of 32` in the log of the screen. It is not drawn. The server gets no answer, says after 15 s that the screen is not done, and connects again.
- Another band while the page is in use happens only when the temperature really changes. The log then has a line with the new pushes, and the page goes on.

**The page hears the temperature only at the start** until `screen.rs` calls `Page::set_temperature` once a minute with the answer of `Thermometer`.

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
