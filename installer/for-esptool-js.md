# For esptool-js

Not sent. Version 0.8.0, ESP32-S3 behind a CH34x (1a86:7522), macOS with the driver of WCH, Electron 45.

## 1. `readFlash` cannot go on after a lost byte

On a busy computer bytes get lost between the USB chip and the program. At 921,600 baud 5 of 12 reads of 128 KB had a hole, with one or with four blocks under way, at 460,800 1 of 8, at 230,400 none of 4. Each hole that we could place was one piece of 1 to 801 bytes, and holes came while the page itself was never more than 5 ms late. `espflash`, without a browser, failed in the same way in 3 of 4 reads of 256 KB, so neither Web Serial nor the read loop is the cause. It fits a USB chip whose buffer of about 128 bytes runs over when the computer fetches too late: blocks of 128 bytes lost a lot, blocks of 64 bytes nothing in 4 reads of 64 KB.

`readFlash` notices it ("Corrupt data, expected 0x1000 bytes but received 0xfe5 bytes. Reset the chip before retrying.") and throws, and everything read before is gone. A lost SLIP end shows as "No serial data received" after `FLASH_READ_TIMEOUT`, 100 seconds.

A reset is not needed. The stub only waits for acknowledgements. This made it listen again, for reads of at most 0x4000 bytes, which is the whole window:

```js
await transport.drainInput(200, 5000) // first let it send the rest of the window
await transport.write(new Uint8Array(Uint32Array.of(0x4000).buffer))
await transport.drainInput(200, 5000) // the digest
```

An acknowledgement that comes before the stub has sent everything leaves it waiting for good.

Proposal: `readFlash` reads in pieces of one window, each with its digest, and reads a damaged piece again.

## 2. `drainInput` stops too early for this

By default it waits at most 400 ms. One window of 16 KB takes 1.4 seconds at 115,200 baud.

## 3. `WebUSBSerialPort` always has a gap between two transfers

`createStreams` asks for 64 bytes with `transferIn`, waits for them, and only then asks again. In between nobody fetches anything from the chip. Several transfers under way at the same time, and larger ones, would close the gap. We saw lost bytes over WebUSB too, but did not measure this change.

## 4. The two texts for silence are swapped

In `Transport.read`, `payload === null` means that nothing came, but it says "Serial data stream stopped: Possible serial noise or corruption". A packet that broke off says "No serial data received".

## 5. The revision of the ESP32-S3

`runStub` calls `getChipRevision`. Espressif's own QEMU crashes at the register that it reads there, so we leave it out.
