# 01 Hardware: reTerminal E1003

Sources: `SCH pN` = Seeed schematic v1.0 (2025-12-25), page N of 8, read as rendered images: https://files.seeedstudio.com/wiki/reterminal_e10xx/img/e1003/202004522_reTerminal_E1003_V1.0_SCH_251231.pdf
`ITE pN` = IT8951 D-version datasheet V0.2.4.3, PDF page N: https://files.waveshare.com/upload/1/18/IT8951_D_V0.2.4.3_20170728.pdf
`EINK pN` = ED103TC2 formal spec V1.0, PDF page N: https://files.pine64.org/doc/quartz64/Eink%20P-511-828-V1_ED103TC2%20Formal%20Spec%20V1.0_20190514.pdf
A name with a path, like `FastEPD/src/FastEPD.h`, is a file in the project of that name, as it was then: [Seeed_GFX](https://github.com/Seeed-Studio/Seeed_GFX), [ESPHome](https://github.com/esphome/esphome), [FastEPD](https://github.com/bitbank2/FastEPD), [M5EPD](https://github.com/m5stack/M5EPD), [epdiy](https://github.com/vroland/epdiy), [reterminal-e1003-rs](https://github.com/andymac4182/reterminal-e1003-rs), [oshw](https://github.com/Seeed-Projects/OSHW-reTerminal-Series-E-D). Most of this is read and not tested on a device. The schematic is v1.0; your board revision is unverified.

## Bottom line
- The ESP32-S3 reaches the IT8951 over 4-wire SPI only. Spec max is 24 MHz. On E1003, 20 MHz corrupts frames on some units; 10 MHz is the proven setting.
- SPI alone rules out 60 full frames/s: one 4bpp frame takes 526 ms at 20 MHz, one 1bpp frame 131 ms (arithmetic in section 2). Small dirty rectangles are the only fast path on the stock wiring.
- Best hardware hack: the IT8951 USB pair is on test pads TP26/TP27. ITE claims up to 30 MB/s over USB, but it needs an external high-speed USB host. The ESP32-S3 cannot do it. Unverified on E1003.
- The panel is on a standard 40-pin FPC and can be unplugged and driven by another board.
- The ESP32-S3 on this board cannot drive the panel directly: only 2 uncommitted GPIOs are on the header, and about 21 are needed.

## 1. IT8951 variant and wiring
- Part: U23 `IT8951E/DX`, LQFP-128 (SCH p7). /DX = D version with 32 Mbit (4 MB) SDRAM; only the "-64" parts have 8 MB (ITE p27 Table 5-14, p57 ordering).
- 4 MB holds one full 8bpp frame: 1872 x 1404 = 2,628,288 B, leaving 4,194,304 - 2,628,288 = 1,566,016 B. So no second full 8bpp frame (inferred; the firmware's own memory use is unknown).
- Power: GPIO21 enables a 1.8 V buck (ETA3410), and that rail enables the IT8951 3.3 V load switch U20. GPIO11 switches VSYS to the EPD PMIC through U22 (SCH p4). Both enables have a 100k pull-down (R40 on GPIO21, R44 on GPIO11), so both supplies are off while the ESP32 is in reset.

| Interface | State on E1003 | Evidence |
|---|---|---|
| SPI slave | In use. CFG[2:0] strapped 001 = SPI (R185 up, R194/R196 down). SCK7 and MOSI9 through 22R, MISO8 through 0R, CS10 direct. HRDY to GPIO13, RESET# to GPIO12 | SCH p7; ITE Table 7-1 |
| I80 16-bit | Not reachable. HOST_HDB0-15, HWE#, HRD#, HCS# are no-connect with no pads. Would need soldering to LQFP pins plus a CFG0 strap change | SCH p7 |
| USB 2.0 device | D- on TP26, D+ on TP27. USB PHY supplies and 12 MHz crystal are fitted. Not wired to the USB-C port or the ESP32 | SCH p7 |
| UART | IT8951 RX from GPIO17, TX to GPIO18 through 0R (R251, R246), also TP37/TP43. Protocol unknown | SCH p7 |
| I2C host | Same pins as SPI, needs CFG=110 or 111. Slower than SPI, no use | ITE Table 7-1 |
| Firmware flash | U24 ZB25VQ32 (4 MB, 3.3 V), private to the IT8951. Pads: CS TP28, SI TP29, SO TP30, SCK TP33, GND TP34. Not on the ESP32 bus | SCH p7 |

- SPI SCK/MOSI/MISO also have pads TP40/TP41/TP42. The microSD card shares this bus (CS GPIO14) with 4.7k pull-ups on CS, MOSI and MISO (SCH p7, p8). SD traffic and frame uploads compete, and the stub may hurt signal quality (inferred).
- Reading U24 with an external programmer looks feasible with the IT8951 held in reset. Whether it releases the flash pins in reset is unverified.
- USB: ITE's guide describes a mass-storage device taking vendor SCSI commands, with "fast write" 0xA5 up to 30 MB/s: https://files.waveshare.com/upload/c/c9/IT8951_USB_ProgrammingGuide_v.0.4_20161114.pdf (p10). At that claimed rate an 8bpp frame is 2,628,288 / 30,000,000 = 88 ms, about 11 fps. Waveshare's 10.3in HAT runs the same panel resolution over USB, and says the SPI/I80 switch does not matter for USB: https://www.waveshare.com/wiki/10.3inch_e-Paper_HAT
- Unverified: whether Seeed's IT8951 firmware leaves USB enabled. Cheap test: solder TP26, TP27 and GND to a USB cable, hold GPIO21 high, and see if a PC enumerates it.

## 2. SPI clock

| Who | Write clock | Source |
|---|---|---|
| IT8951 spec max | 24 MHz (min 20 ns high and 20 ns low) | ITE p51 Table 9-4 |
| Seeed_GFX, E1003 setup | 10 MHz write, 4 MHz read | `Seeed_GFX/User_Setups/Setup522_Seeed_reTerminal_E1003.h`, `XIAO_SPI_Frequency.h` (EPAPER_ENABLE branch) |
| Seeed_GFX, XIAO 10.3in setup | 40 MHz on XIAO ESP32-S3 (over spec) | `Seeed_GFX/User_Setups/Setup511_Seeed_XIAO_EPaper_10inch3.h:51` |
| ESPHome `seeed-reterminal-e1003` | 20 MHz, 1 MHz probe | `esphome/esphome/components/it8951/display.py:163`, `it8951_defs.h:69` |
| Zephyr E1003 board | 10 MHz | https://github.com/zephyrproject-rtos/zephyr/blob/main/boards/seeed/reterminal_e1003/reterminal_e1003_procpu.dts |
| FastEPD (TRMNL) | 10 MHz now, was 20 | `FastEPD/src/FastEPD.h:324` |
| M5EPD (M5Paper) | 10 MHz | `M5EPD/src/M5EPD_Driver.cpp:22` |
| M5GFX (M5Paper) | 40 MHz write, 20 MHz read (over spec) | https://github.com/m5stack/M5GFX/blob/12a1e2e8f16d045a7c71cc5d8f5d580e20ce82af/src/M5GFX.cpp#L994 |

- 20 MHz on E1003 is unit-dependent. One owner measured 13/55 garbled frames at 20 MHz and 0/31 at 10 MHz: https://github.com/bitbank2/FastEPD/issues/45. A second project rejected 20 MHz for diagonal tearing (`reterminal-e1003-rs/README.md:88`). A third runs 20 MHz and publishes timings: https://github.com/ranse1/esphome-seeedstudio-e1003-patches. Nobody reports 12-16 MHz.
- The host gets no error on corruption, so test a clock by reading IT8951 memory back at a low read clock.
- I found no report of an E1003 running above 24 MHz. M5GFX's 40 MHz is a different, smaller board. epdiy does not use an IT8951.
- Transfer time, payload bits / clock, no overhead. Frame = 2,628,288 px, so 4bpp = 10,513,152 bits and 1bpp = 2,628,288 bits:

| Clock | 4bpp full | 1bpp full | 4bpp 400x300 (480,000 bits) |
|---|---|---|---|
| 10 MHz | 1051 ms | 263 ms | 48 ms |
| 20 MHz | 526 ms | 131 ms | 24 ms |
| 24 MHz | 438 ms | 110 ms | 20 ms |
| 40 MHz (over spec) | 263 ms | 66 ms | 12 ms |

- Cross-check: 543 ms measured for a full 4bpp frame at 20 MHz (ranse1 README) against 526 ms computed.

## 3. Panel connector and PMIC
- J8 `AFC24-S40FIA-00`, 40 signal pins plus 2 shield pins (SCH p6). Mating part on the panel side is listed as `196033-40041` (EINK p6). Pitch is 0.5 mm per the epdiy thread below, not from a datasheet.
- J8 pinout matches EINK p6 one to one:

| Pins | Signal | Pins | Signal |
|---|---|---|---|
| 1 / 3 | VGL -20 V / VGH +28 V | 23-30 | D8-D15 |
| 5, 11 | VDD 3.3 V | 31 | XSTL (from SDCE_N0) |
| 6 | MODE (10k to 3.3 V) | 32 | XLE |
| 7 / 8 | CKV / SPV | 33 | XOE (10k to 3.3 V, IT8951 link not fitted) |
| 9, 12, 22 | GND | 34 | TEST (to 3.3 V) |
| 10 | VCOM | 36 / 38 | VPOS +15 V / VNEG -15 V |
| 13 | XCL | 40 | BORDER (0R to VCOM) |
| 14-21 | D0-D7 | 2, 4, 35, 37, 39 | NC |

- PMIC: U21 `TPS651851RSLR` makes +15, -15, +28, -20 V and VCOM. It is controlled by the IT8951 over a private I2C bus (pads TP38 SCL, TP39 SDA) plus WAKEUP, PWRUP and VCOM_CTRL (SCH p6, p7). The ESP32 has no direct link to it.
- VCOM is per panel and printed on the FPC label. One owner's label says -1.56 V while ESPHome defaults to 1400 mV: https://github.com/esphome/esphome/issues/22307. E Ink wants VCOM within 0.1 V of the assigned value (EINK, section 6.2 notes). Read your label before tuning waveforms. Reports differ on whether E1003 accepts host VCOM writes; ESPHome uses selector 0x0002 (`display.py`, E1003 model comment).
- Panel limits: 85 Hz max refresh (EINK p12). Its 85 Hz timing uses a 33.33 MHz XCL at 8 px per clock (EINK p13): (18+17+234+7) / 33.33 MHz = 8.28 us per line, x 1421 lines = 11.77 ms = 85 Hz.
- Unplugging the panel is electrically fine. Known boards for it: Seeed EE03 (IT8951, reported working) and epdiy v7 (reported working with poor grayscale). epdiy needs a cable that reverses pins 1-40: https://github.com/vroland/epdiy/discussions/359
- Touch has its own 6-pin FPC, J3 (SCH p6), so a replacement board must also handle the GT911.

## 4. GPIOs and direct parallel drive
- Header J2, 6 pins: 3V3 (switched by GPIO46), GND, GPIO47, GPIO6, GPIO20 SCL, GPIO19 SDA (SCH p8).
- Only GPIO47 and GPIO6 are uncommitted. Both have 100 nF to GND (C195, C196), so they suit buttons and ADC, not fast signals, until the capacitors are removed. Seeed's wiki lists GPIO47 as analog capable; ESP32-S3 ADC pins are GPIO1-20 (from memory, not re-checked).
- GPIO19/20 carry the shared I2C bus: GT911, SHT40 0x44, PCF8563 0x51, SY6974B charger 0x6B. These are also the S3's native USB pins, so native USB is unavailable without rework.
- GPIO17/18 are recoverable at TP37/TP43 if the IT8951 UART is not used.
- Other assignments (SCH p5): 1 VBAT_ADC, 2 TOUCH_INT, 3/4/5 keys, 14 SD_CS, 15 SD_DET, 16 LED (active low), 38 MIC_EN, 39 SD_EN, 40 VBAT_EN, 41/42 PDM data/clock, 43/44 UART0, 45 buzzer, 48 TOUCH_RES. GPIO33-37 are unconnected on the board; the R8 part uses them for octal PSRAM.
- Direct drive needs 16 data + XCL, XLE, XSTL, CKV, SPV = 21 signals, plus PMIC control. It would also mean isolating the IT8951 outputs, which share the same nets. Not practical on this PCB.
- The ESP32-S3 can do it on other boards. epdiy v7 uses the S3 LCD peripheral with a 16-bit bus (`epdiy/src/board/epd_board_v7.c`, `epdiy/src/output_lcd/lcd_driver.c`). epdiy has no ED103TC2 entry; the nearest is ED103MC2, same resolution, at 11 MHz (`epdiy/src/displays.c:85`). FastEPD does define ED103TC2 (`FastEPD/src/FastEPD.inl:1871`).
- epdiy scan rate at 11 MHz: 234 clocks per line / 11 MHz = 21.3 us, x 1404 = 29.9 ms, so at most 33 scans/s before blanking. 60 scans/s needs at least 234 x 1404 x 60 = 19.7 MHz plus blanking. A scan is one waveform step, not one finished image.
- Battery: GPIO1 gets half its voltage (R19 and R21, 10k each) while GPIO40 is high (SCH p4), and Seeed's firmware for this device multiplies by 2 too (`oshw/examples/official/SenseCraft_HMI/src/boards/common/battery_gauge.cpp`). The charger has no interrupt line to the ESP32: `ESP_IO/SY_INT` ends at TP53 and has no pin on the sheet of the ESP32. Nothing else that comes with USB reaches a pin that wakes it: the serial chip is on GPIO43 and 44, and only 0 to 21 can. So the firmware asks it every 3 seconds. It sends the state and the voltage every minute and when the state changes; the server makes a percentage of it (`server/src/battery.ts`). Not yet compared with a multimeter.
- Without a battery: put the line `battery=none` in the settings of the screen. The firmware then turns the charger off at every start, because it would start and stop charging all the time, and lets the device take 1000 mA from USB, so the supply has to deliver that. The charger keeps this until it loses its power, so to put a battery back: remove the line and write the settings, **unplug USB**, put the battery in, plug USB in. Otherwise the battery never charges.
- With a battery on USB all day: put the line `charge=half` in the settings. Charging then ends at 3.856 V, about half on Seeed's curve, and starts again 200 mV lower, with 480 mA. Without the line it is what the charger does by itself, 4.208 V. The firmware looks every 3 seconds while there is USB, and writes only when something is different (`protocol/src/charger.rs`: which bits, and the tests that keep it from writing any other). **The charger keeps what was written when the ESP32 restarts or gets another version.** So before installing a version that does not know the line, take the line out and start once: that writes the usual values. A battery that is fuller than half does not come down by itself on USB, and above 4.01 V the charger then reports a battery fault. That is no harm: it means that it does not charge. **Not yet tried on the device.**

## 5. Flash, back up, recover
- USB-C goes only to a CH340K UART bridge on GPIO43/44, with DTR/RTS auto-reset (SCH p5). macOS needs the WCH driver; the port is `/dev/cu.wchusbserial*`. The power switch must be ON and the device awake: https://wiki.seeedstudio.com/getting_started_with_reterminal_e1003/
- Back up first. The image holds your Wi-Fi credentials. Command from the Zephyr board docs (macOS port substituted):
  `esptool -c esp32s3 -p /dev/cu.wchusbserialXXXX read-flash 0x0 0x2000000 fw-backup-32MB.bin`
  https://github.com/zephyrproject-rtos/zephyr/blob/main/boards/seeed/reterminal_e1003/doc/index.rst
- Time at 10 bits per byte: 33,554,432 x 10 / 115200 = 49 min; at 460800, 12 min. Read twice and compare SHA-256. If the esptool stub fails with `attach_flash`, add `--no-stub` (reported in https://github.com/dmellok/tesserae-device-firmware).
- Restore: `esptool -c esp32s3 -p PORT write-flash 0x0 fw-backup-32MB.bin`.
- Without a backup: Seeed's web flasher with "Full Flash" returns it to factory state: https://sensecraft.seeed.cc/hmi/tools/firmware. Source for the SenseCraft firmware is in `oshw/examples/official/SenseCraft_HMI`, with binaries at https://github.com/Seeed-Projects/OSHW-reTerminal-Series-E-D/releases
- Bad app: the ESP32-S3 ROM bootloader still works. If auto-reset fails, internal buttons K4 (BOOT) and K5 (RESET) are on the PCB (SCH p5); opening the case is probably needed (inferred).
- The backup does not cover U24, the IT8951's own firmware and waveform flash. Do not write to it without a separate dump.

## 6. Touch (GT911)
- Wiring: SDA19, SCL20, INT GPIO2, RESET GPIO48, address 0x5D or 0x14 depending on INT level at reset (SCH p6; `esphome/esphome/components/gt911/touchscreen/gt911_touchscreen.cpp:11`).
- Datasheet: 5 points, 100 Hz report rate, I2C up to 400 kbit/s, intended for 7-8in panels: https://files.waveshare.com/wiki/common/GT911_EN_Datasheet.pdf. The report period is configurable as 5+N ms in register 0x8056: https://orientdisplay.com/pdf/GT911.pdf. The values in Seeed's config are unverified; read 0x804C (max points) and 0x8056 on the device.
- Support: ESPHome (up to 5 touches), Zephyr, Seeed `E1003_TouchDraw`, and the Rust firmware. Seeed's example polls every 30 ms, about 33 Hz (`oshw/examples/base/E1003_TouchDraw/E1003_TouchDraw.ino:61`); use INT instead for low latency. ESPHome needs `mirror_x: true` to match the display: https://wiki.seeedstudio.com/reterminal_e10xx_with_esphome_advanced/
- Known issues: GT911 left running costs about 4 mA in deep sleep (4.5 mA down to 0.46 mA when held in reset): https://github.com/usetrmnl/trmnl-firmware/pull/938. GPIO48 loses power in deep sleep, so touch-to-wake needs a workaround: https://github.com/FrameOS/frameos/pull/1200. The Rust firmware re-validates touch after every panel refresh and resets it if needed (`reterminal-e1003-rs/docs/FIRMWARE.md:57`).

## 7. Pins in deep sleep

Our firmware has never slept with a meter on it. Measured by others: 0.17 mA for the whole board with touch asleep, 5.5 mA with touch listening ([tesserae 327](https://github.com/dmellok/tesserae/issues/327)); 0.46 mA with the touch controller held in reset ([TRMNL 938](https://github.com/usetrmnl/trmnl-firmware/pull/938)); below what a multimeter shows with all of these held ([ar0v3r](https://github.com/ar0v3r/reTerminal-E1003-ESPHome), [TRMNL 572](https://github.com/usetrmnl/trmnl-firmware/issues/572)).

| GPIO | What | In `board::sleep` | While awake |
|---|---|---|---|
| 11, 21 | supply of the panel, of the IT8951 | low, held | on |
| 38, 39, 45 | microphone, SD card, buzzer | low, held if that works, see below | low |
| 2 | interrupt of the touch controller | low, held, because its sleep command needs that | input |
| 48 | reset of the touch controller | not held: a pull-up on the board would take current. TRMNL holds it low instead of the command. Not both without a meter | high |
| 40 | battery divider | low, not held | on to measure |
| 3, 4, 5 | buttons | wake it, all three over `ext1`. `ext0` breaks when digital pins are held | input |
| 16 | LED, on when low | never held | not used |

- **No internal pull-up on a held pin**: it stays on in sleep. About 70 uA each, calculated by tesserae.
- **Pins above 21 need `DG_PAD_AUTOHOLD_EN`, and with it esp-hal may stand still before it sleeps**, on a board with PSRAM like ours ([esp-hal 6617](https://github.com/esp-rs/esp-hal/issues/6617), open; someone else could not repeat it). A chip that stands still would empty the battery that the sleep protects. So the watchdog restarts it after 5 s, and from then on, until all power is gone, it sleeps without holding 38, 39 and 45. That is noted in the register `STORE0`, because deep sleep takes the power off the RTC memory.

## 8. Buzzer and thermometer

- **Buzzer:** BUZ1 `MLT-8530` between 3.3 V (through R103, 20R) and transistor Q7, which GPIO45 switches (SCH p8). It is a coil without a tone of its own: it needs a square wave, and Seeed's `Buzzer_Control` gives it one with `tone()`. Loudest near 2700 Hz, at least 80 dB at 10 cm with 5 V and equal halves; coil 16 ohm, at most 95 mA ([sheet](https://datasheet.lcsc.com/datasheet/pdf/429a3f1176f34fa8b02d5f08c113d47d.pdf)). Shorter pushes make it softer. High for long would only warm the coil, at 3.3 V / 36 ohm = 90 mA **[calc]**, so the pin has to rest low. R99 does that when nobody drives it.
- **Ours** uses the RMT part of the ESP32, which counts the pushes itself. A click is 1 to 10 pushes, at most 3 ms. `cd firmware && ./run click` plays all six.
- **Thermometer:** the SHT40 (0x44) is in the case, so the device warms it. **For ours nobody has measured how much.** Someone measured an E1001, a smaller sister, against another thermometer: 1.5 °C too warm on a cable (1.2 to 1.9), 2.9 °C while it charged, humidity 4 points too low ([smartzone.de](https://www.smartzone.de/seeed-reterminal-e1001-test/)). The E1003 has another case and a display chip that ESPHome users can switch off and we do not, so take that as an order of size, not as our number. In a recess in the wall it is probably more. [09](09-driver-on-the-device.md), test 4, says how to measure it.

## Open questions, cheapest first
1. VCOM on your FPC label.
2. Highest clean SPI clock on your unit: sweep 10 to 24 MHz with memory readback.
3. Does the IT8951 enumerate on TP26/TP27?
4. GT911 config registers 0x804C and 0x8056.
