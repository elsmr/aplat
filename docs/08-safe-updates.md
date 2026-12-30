# New versions over Wi-Fi, and going back by itself

A screen gets a new version from the server, when a person starts it. If the new version does not work, the old one comes back without a cable. Tried in an emulator and with pretend screens, **not on the device**. The emulator has no Wi-Fi and cannot show the watchdog.

The flash has two places for the firmware, `ota_0` and `ota_1` (`firmware/partitions.csv`): one runs, the other is free. The bootloader that espflash installs never goes back when a new version is bad. `firmware/bootloader.bin` does.

## How it works

1. `./run` builds the firmware and signs it with the key of the owner (`firmware/sign.ts`). The file goes next to the settings of the server, or into the Docker image.
2. A person starts it for one screen. The server offers it: signature, size, time and hash.
3. The screen checks that (`firmware/src/update.rs`), then asks for the firmware, 4 KB at a time. In between it goes on with its page and touches.
4. It writes each part to the free place, reads all of it back and compares the hash.
5. Only then it tells the bootloader, in one write, to start the new version once. It restarts.
6. The new version passes when it has drawn something and one connection to the server has lasted a minute. Then the bootloader keeps it.
7. Any restart before that brings the old version back: a crash, a power cut, or the reset when a program opens the USB port. A watchdog restarts the device after 5 minutes without passing (`firmware/src/trial.rs`).

## What can go wrong

| What | What happens |
|---|---|
| Wrong signature, for another kind of screen, too big, or not built later than the version that runs | Refused before anything is written |
| The connection or the power goes while it receives | The old version goes on or starts again. The part that came is not used. Start it again |
| It arrives damaged, or the flash is worn | The hash is wrong, so the bootloader never hears of it |
| The power goes while it tells the bootloader | Either the old version starts, or the new one on trial. The entry of the old version is not touched |
| The new version crashes, hangs, draws nothing or does not reach the server | The old version is back after the restart, at most 5 minutes later |
| The server or the page is away during the trial | A good version goes back too. Start it again |
| Another version is offered during a trial | Refused, because the old version is still needed |
| The bootloader is one that cannot go back | Refused before anything is written |
| The server is newer than the screen | It works. The server takes version 3 of the protocol and all later ones, and never sends version 3 something new |
| The screen is newer than the server | From version 4 on that works. A server from before version 4 refuses it: the page stays, with the sign for no server, until the newer server is back. **So the server goes first** |
| The screen goes from version 5 of the protocol back to 4 | It works, but does not go on alone. The pages in its flash stay there unused |
| The key of the owner is lost | Screens go on, but need the cable once for a version with a new `owner.pub` |

What still needs the cable:

- A version that works for a minute, passes, and then breaks for good. So give a new version to one screen first and look at it for a while.
- A server that no longer takes the version of the protocol that a screen speaks (`OLDEST` in `server/src/protocol.ts`). Update all screens before raising it.

The bootloader, the partition table and the settings are never changed over Wi-Fi. Whoever has the key of the owner and gets into the server can install anything.

## The key

It is in `~/.config/aplat/firmware.pem`, only on the computer where you build and only for you to read. Its public half is `firmware/owner.pub`, which is built into the firmware. **Keep a copy**, for example in your password manager. `node sign.ts new-key` in `firmware/` made both, and never writes over a key.

### The key of the releases

Releases are signed on GitHub, with a key of their own that is only there: `SIGNING_KEY` in the environment `release`, and a copy with the owner. `.github/workflows/release.yml` gets it in one job that builds nothing, and only after the owner said yes to that release.

- **When it is lost:** screens go on, but take no new version any more. Make a new key, and every screen needs the cable once, with the installer.
- **When it is stolen:** whoever has it can make firmware that every screen takes. They still have to get it into the Aplat of somebody, because a screen asks only that. So act at once: say no to every release that waits, delete the secret, and release a version with a new key, as below. A screen that has that version is safe. One that has not still takes what the thief signs.

GitHub needs this, once:

1. An environment `release`: the owner has to say yes, only tags like `v*` may use it, and admins cannot go past it. The owner may say yes to a release of their own. In it the secret `SIGNING_KEY`, the text of the file with the private key.
2. A rule for tags like `v*`: only the owner makes, moves or deletes one.
3. After the first release, both packages `aplat` and `aplat-home-assistant` are made public by hand.
4. Cloudflare builds the installer from each commit on `main` and shows it at https://aplat.elsmr.dev/install/. It has no firmware: `installer/worker.ts` takes that from the release with the number that an Aplat asks for, or from one called `dev`. The Worker is connected to this repository with `pnpm --dir installer site` to build, `npx wrangler deploy -c installer/wrangler.jsonc` to deploy, and the variables `NODE_VERSION` 26 and `PNPM_VERSION` 12.5.1.
5. On npm the packages `@elsmr/aplat` and `@elsmr/create-aplat` get this repository and `release.yml` as their trusted publisher, with leave to use `npm publish`. npm offers that only for a package that is there already, so before the first release the owner publishes both once by hand: `node cli/pack.ts`, then `npm publish` for each file in `release/out/npm`, `@elsmr/aplat` first. That has to be another number than the one of the release, and npm forgets a trusted publisher that is not used within two days.

`node release/release.ts 1.4.0` says all steps, and with `--trial` it does those that this computer can, with a key that is only for that.

### Another key

A screen takes only what is signed with the key that it knows, and then knows the one that was built in. So the version in between is signed with the old key and has the new one in it. In `firmware/`, with the new public half in `owner.pub` already:

```sh
git show <commit with the old key>:firmware/owner.pub > target/known.pub
KNOWN=target/known.pub SIGN=../server/screens.json.firmware ./run screen
```

`sign.ts` refuses every other mix: a key that the screens do not know, or a firmware that knows another key than `owner.pub`. Not tried on a screen yet. If a screen misses this version, it needs the cable once.

## Giving a screen a new version

In bash, in `firmware/`. `SETTINGS` is the file that the server reads, `hall` the id of the screen:

```sh
SETTINGS=../server/screens.json
SIGN=$SETTINGS.firmware ./run screen
curl -X POST http://127.0.0.1:4180/api/screens/hall/update
curl -s http://127.0.0.1:4180/api/screens    # again and again: "firmware" and "update"
```

`update` goes from `sending` with a `percent` to `starting`, `trial` and after a minute `done`. With `failed` it has a `problem`. An older commit counts as new when you build it again, so this is also how to go back on purpose.

**For everybody:** `SIGN=aplat.firmware ./run screen`, and then build the image. It takes `firmware/aplat.firmware` and `aplat.licenses.txt` along, and every Aplat with that image offers it. When one is not there, the build says so and goes on, and Aplat says it in its log. With `--build-arg FIRMWARE=needed` the build stops. An own file next to the settings goes first, also when it is older.

`firmware/start.bin` is what the installer writes in front of the firmware: the bootloader and the table of partitions. `./run` makes it again each time, so commit it when it changed.

## Installing by cable

A screen needs this once before it can get versions over Wi-Fi, after the server is new. In bash, in `firmware/`, with the screen on USB and no other program on its port:

```sh
export PORT=$(ls /dev/cu.wchusbserial* | head -1)
BOOTLOADER=bootloader.bin ./run screen
```

This writes the bootloader, the partition table and the firmware, and clears the choice of version. The settings stay. It worked if the page comes back and the log that `run` names has `len:0xf34`, the first part of this bootloader (the one of espflash has `len:0x13b0`). The version starts without a trial.

Always use `BOOTLOADER=bootloader.bin`. Without it, `run` puts the bootloader of espflash back, and then the screen refuses new versions.

For the first time on another screen, first save the start of its flash:

```sh
. ~/export-esp.sh
B=~/before-rollback-<its name>.bin
espflash read-flash --chip esp32s3 --port $PORT --baud 115200 --block-size 1024 --max-in-flight 1 --non-interactive 0x0 0x10000 $B
chmod 600 $B; stat -f %z $B    # 65536; it holds the Wi-Fi password
```

## Back to the bootloader of espflash

```sh
espflash erase-parts --chip esp32s3 --port $PORT --non-interactive --partition-table partitions.csv otadata
./run screen
```

This also works when the screen does not start at all, because the chip itself takes programs over USB. If the settings are damaged: `espflash write-bin --chip esp32s3 --port $PORT --non-interactive 0x0 $B`, then the two commands above.

`bootloader.bin` comes from Espressif's Arduino release 4.0.0 (`esp32s3-libs`, ESP-IDF 6.1.1), made into a file with esptool. espflash sets the size of our flash in it.

## Trying it

The program `trial` takes and passes versions with the same code as `screen`, without Wi-Fi or display. On trial it does what `APLAT_PLAN` said when it was built: `crash`, `pass`, or else hang. Otherwise it takes the signed file in the partition `test`.

### In the emulator

Espressif's own QEMU, from https://github.com/espressif/qemu/releases; the one from Homebrew does not know this chip. It takes at most 16 MB of flash. Stop it with Ctrl-A, then X. In bash, in `firmware/`:

```sh
. ~/export-esp.sh
cargo build --release --features screen --bin trial
espflash save-image --chip esp32s3 --flash-size 32mb --merge --skip-padding --bootloader bootloader.bin \
  --partition-table partitions.csv target/xtensa-esp32s3-none-elf/release/trial target/old.bin
APLAT_PLAN=crash SIGN=target/new.signed ./run trial
head -c $((16 << 20)) /dev/zero | LC_ALL=C tr '\0' '\377' >target/flash.bin
put() { dd of=target/flash.bin bs=4096 seek=$(($1 / 4096)) conv=notrunc 2>/dev/null; }
put 0 <target/old.bin
put 0x810000 <target/new.signed
qemu-system-xtensa -nographic -machine esp32s3 -m 8M -drive file=target/flash.bin,if=mtd,format=raw
xxd -s 0xd018 -l 1 target/flash.bin; xxd -s 0xe018 -l 1 target/flash.bin    # 02 passed, 04 went back
```

Its ESP32-S3 has watchdogs that never restart the chip (`hw/xtensa/esp32s3.c` does not connect them), so to end a hang do it by hand: Ctrl-A, then C, then `system_reset`.

What happened on 26 Dec 2026:

| New version | Result |
|---|---|
| crashes | The old version starts again, the new one is marked 4. The same from `ota_0` and from `ota_1` |
| passes | Marked 2. It can then take the next version itself |
| hangs | After `system_reset` by hand the old version is back. **The watchdog itself was not seen to restart anything** |
| forged, built earlier, larger than 4 MB, one bit changed on the way, or with the bootloader of espflash | Refused with the right reason, the choice of the bootloader is unchanged |
| power cut (emulator killed) at 20 moments while it starts and receives, and at 20 from the write for the bootloader up to a second later | The old version starts, or the new one on trial, and a second try works |

Reading and checking need at most 12 KB of the 64 KB stack.

### On the device

The old page stays on the glass while `trial` runs, because that does not touch the display.

First the server, then the screen: start the server of this version and see that the page still comes with the old firmware. `curl -s http://127.0.0.1:4180/api/screens` then has `"firmware":"0.1.0"`, and starting an update answers that it needs the cable once.

| | Do | See |
|---|---|---|
| 1 | Install by cable, see above | The page is back. `firmware` is the commit and the time |
| 2 | `SIGN=$SETTINGS.firmware ./run screen`, then start the update as above. Change something on the page meanwhile, with a finger | The page goes on, maybe with short stops. `percent` rises; how fast is not measured. Then the screen flashes, the page is back, `trial`, and after a minute `done` with the new `firmware` |
| 3 | `APLAT_PLAN=crash SIGN=$SETTINGS.firmware ./run trial`, start it | At `starting` the page stops. Within a minute it is back, with `failed` and "went back to" |
| 4 | `SIGN=$SETTINGS.firmware ./run trial`, start it. This one hangs | Nothing for 5 minutes, then as in 3. **This is the proof of the watchdog.** If it does not come back within 7 minutes, take the power away for a moment: then the old version starts |
| 5 | Sign `screen` again, start it, and stop the server at about half | The page stays. After starting the server again `firmware` is still the one of step 2 and `update` is `null`. A second try works |
| 6 | Sign `screen` again, start it, and take the power away during `trial` | The version from before is back, `failed` |

Do step 4 before trusting any of this. At the end sign `screen` once more, so that no `trial` lies next to the settings.

What only the device can show: the watchdog, writing to the flash next to Wi-Fi and the display, and how long the page stops for each part. The emulator restarts and writes much like it, but it has no Wi-Fi, no panel and no real power cut.
