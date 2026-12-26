# Going back to the old version by itself

The flash has two places for the firmware, `ota_0` and `ota_1` (`firmware/partitions.csv`). The bootloader that espflash installs never goes back when a new version is bad. `firmware/bootloader.bin` does. Tried in an emulator only, **not on the device**, and the emulator cannot show the watchdog. Receiving an update over Wi-Fi does not exist yet.

## How it works

1. A new version is written to the place that is not in use and marked as new.
2. The bootloader starts it once.
3. The version passes when it has reached the server and both know the key (`firmware/src/trial.rs`). Then the bootloader keeps it.
4. Any restart before that brings the old version back: a crash, a power cut, or the reset when a program opens the USB port. A watchdog restarts the device after 5 minutes without passing.

- A server that is off for those 5 minutes also brings the old version back.
- A version that breaks after it has passed stays.
- Installing by cable is not a trial: that version starts without having to pass.
- The firmware also runs with the bootloader of today. Then nothing is ever on trial.

`bootloader.bin` comes from Espressif's Arduino release 4.0.0 (`esp32s3-libs`, ESP-IDF 6.1.1), made into a file with esptool. espflash sets the size of our flash in it.

## First installation

Needs a yes from the owner. In bash, in `firmware/`, with the screen on USB and no other program on its port:

```sh
. ~/export-esp.sh
export PORT=$(ls /dev/cu.wchusbserial* | head -1)
B=~/Backups/reterminal-e1003/before-rollback.bin
espflash read-flash --chip esp32s3 --port $PORT --baud 115200 --block-size 1024 --max-in-flight 1 --non-interactive 0x0 0x10000 $B
chmod 600 $B; stat -f %z $B    # 65536; it holds the Wi-Fi password
BOOTLOADER=bootloader.bin ./run screen
```

This replaces the bootloader, the partition table (the same as now) and the firmware, and clears the choice of version. The settings stay. It worked if the page comes back and the log that `run` names has `len:0xf34`, the first part of the new bootloader (the one of today has `len:0x13b0`).

From then on always use `BOOTLOADER=bootloader.bin`. Without it, `run` puts the bootloader of today back.

## Back to today

```sh
espflash erase-parts --chip esp32s3 --port $PORT --non-interactive --partition-table partitions.csv otadata
./run screen
```

This also works when the screen does not start at all, because the chip itself takes programs over USB. If the settings are damaged: `espflash write-bin --chip esp32s3 --port $PORT --non-interactive 0x0 $B`, then the two commands above.

## Trying it

The program `trial` uses the same code as `screen` to pass. As a new version it crashes (`p`), hangs (`h`) or passes (any other letter). In bash, in `firmware/`:

```sh
. ~/export-esp.sh
cargo build --release --features screen --bin trial
elf=target/xtensa-esp32s3-none-elf/release/trial
save=(espflash save-image --chip esp32s3 --flash-size 32mb)
"${save[@]}" $elf target/trial.bin
ones() { head -c $1 /dev/zero | LC_ALL=C tr '\0' '\377'; }
entry() { printf "$1\0\0\0"; ones 20; printf "$2\0\0\0$3"; ones 4064; }
{ entry '\1' '\2' '\232\230\103\107'; entry '\2' '\0' '\164\067\366\125'; } >target/new.bin
```

### In the emulator

Espressif's own QEMU, from https://github.com/espressif/qemu/releases; the one from Homebrew does not know this chip. It takes at most 16 MB of flash. Stop it with Ctrl-A, then X.

Its ESP32-S3 has watchdogs that never restart the chip (`hw/xtensa/esp32s3.c` does not connect them), so for `h` do it by hand: Ctrl-A, then C, then `system_reset`.

```sh
letter=p
"${save[@]}" --merge --skip-padding --bootloader bootloader.bin --partition-table partitions.csv $elf target/old.bin
ones $((16 << 20)) >target/flash.bin
put() { dd of=target/flash.bin bs=4096 seek=$(($1 / 4096)) conv=notrunc 2>/dev/null; }
put 0 <target/old.bin
put 0xd000 <target/new.bin
put 0x410000 <target/trial.bin
printf $letter | put 0x810000
qemu-system-xtensa -nographic -machine esp32s3 -m 8M -drive file=target/flash.bin,if=mtd,format=raw
```

| New version | What happened on 25 Dec 2026 |
|---|---|
| crashes | `RTC_SW_SYS_RST`, the old version starts, the new one is marked 4 (went back) |
| hangs | after `system_reset` by hand the old version starts, the new one is marked 4. **The watchdog itself was not seen to restart anything** |
| passes | marked 2 (passed), starts again after a restart |

### On the device

After the first installation. `screen` stays in `ota_0`, the partitions `ota_1` and `test` are overwritten:

```sh
letter=p
write=(espflash write-bin --chip esp32s3 --port $PORT --non-interactive)
printf $letter$letter$letter$letter >target/plan.bin
"${write[@]}" --after no-reset 0x810000 target/plan.bin
"${write[@]}" --after no-reset 0x410000 target/trial.bin
"${write[@]}" 0xd000 target/new.bin
```

Wait a minute, or 6 minutes for `h`. For `p` and `h` the page comes back. Then try the real program as the new version, with `"${save[@]}" --partition-table partitions.csv target/xtensa-esp32s3-none-elf/release/screen target/trial.bin` and the last two commands again. Read how it ended, which restarts the device:

```sh
espflash read-flash --chip esp32s3 --port $PORT --non-interactive 0xd000 0x2000 target/end.bin
xxd -s 0x1018 -l 1 target/end.bin    # 02 passed, 04 went back
```

At the end `BOOTLOADER=bootloader.bin ./run screen` puts everything in order.

**Do `h` before trusting any of this**: only the device can show that the watchdog restarts it. In the emulator its registers are right: on, restart the system, 6 x 4,000,000,000 ticks of 80 MHz = 300 s, and off after passing.

The emulator also proves nothing about this bootloader on the real board, Wi-Fi and display next to the write that marks a version as passed, or a power cut during that write.
