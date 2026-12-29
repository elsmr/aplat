# 60 Hz on an ESP32 that drives the panel directly

> **Old research, from December 2026.** Some of it is wrong by now and nobody corrects it. This one was only calculated.

This is for a second ESP wired to the panel's data lines (see the [README](../../README.md)). It replaces the CPU estimate in [02](02-modos.md) and [03](03-fast-refresh.md): that one processed one pixel at a time. Nothing here has run on an ESP or a panel.

## The method

1. **Many pixels per instruction.** Keep the state as bit planes: target, and a 3-bit count of scans left. Everything becomes AND, OR and XOR, and the S3 has those for 128 bits at once. My estimate is 40 cycles per 128 pixels, so 20,534 blocks x 60 x 40 = 49M cycles/s, about 10% of both cores.
2. **No bit shuffling on output.** The panel wants 2 bits per pixel. The GPIO matrix can connect any data bit to any pin, so one byte can be "push black" for 8 pixels and the next byte "push white". That leaves one byte interleave (`EE.VZIP.8`).
3. **Skip what is idle.** Only 16x16 tiles that changed or are still being driven are read or written. All others get zeros.
4. **Interlace when busy.** Drive even rows in one scan and odd rows in the next. A pixel should hold its voltage until its row is scanned again, so ink keeps moving. This hold at 30 Hz per row is an assumption to test.
5. **Pass idle rows quickly.** The panel's row clock allows 200 kHz (ED103TC2 spec 6.3), so 5 us per row instead of about 11.7 us. Lower latency, no change to memory load.

## What is left: memory speed

The crate [`drive`](../../drive) is the bit-plane method in Rust. Its tests compare it with a plain counter per pixel (`cargo test`), and an example counts the memory traffic (`cargo run --release --example memory_load`).

Load is memory traffic divided by measured speed: S3 84 read and 49 write MB/s, P4 181 and 180 MB/s with DMA ([source](https://qiita.com/RamTuckey/items/4d487f2b7f5e981c894e)). Above 100% does not fit. It leaves out receiving and unpacking the image, and overhead for small tiles, so aim for 60% at most.

| 60 new images per second | Screen active | S3 | S3 interlaced | P4 | P4 interlaced |
|---|---|---|---|---|---|
| Growing bar | 0.1% | 0% | 0% | 0% | 0% |
| Card 584x376 slides | 9% | 27% | 14% | 10% | 5% |
| Page wipe | 12% | 32% | 18% | 11% | 6% |
| Dithered video 854x480 | 16% | 43% | 22% | 15% | 8% |
| Text scroll 600x800 | 19% | 53% | 26% | 19% | 9% |
| Text scroll, full screen | about 95% | 278% | 139% | 98% | 49% |
| Dithered video, full screen | about 95% | 268% | 134% | 94% | 47% |

## Other limits

- **Ink.** 60 Hz is how often motion starts. A pixel still needs about 100 ms to turn fully black or white, so moving things leave a short trail. The FPGA has the same.
- **Getting the image in.** The S3 receives about 1.6 MB/s over Wi-Fi, or 27 KB per image at 60 per second. One full page compresses to 22-24 KB, a dithered photo or video to much more. So send moves and scrolls as commands and let the ESP do them.
- **P4.** It has no Wi-Fi of its own and needs Ethernet or a second chip. FastEPD has P4 board definitions with a 16-bit panel bus (`FastEPD.inl`, `BB_PANEL_EPDINKY_P4_16`). An ED103TC2 on a P4: not found.
- **Wear.** A hand-made drive scheme must keep black and white pushes balanced.
