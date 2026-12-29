# Web UI on the reTerminal E1003 (2026-12-24)

> **Old research, from December 2026.** Some of it is wrong by now and nobody corrects it. What was built is in [server](../../server/README.md), and the rules for pages in [skills](../../skills/e-ink-pages/SKILL.md).

A name with a path, like `MMD/README.md`, is a file in the project of that name, as it was then: [MMD](https://github.com/mudita/MMD), [RemoteWebViewServer](https://github.com/strange-v/RemoteWebViewServer), [RemoteWebViewClient](https://github.com/strange-v/RemoteWebViewClient), [Tesserae](https://github.com/dmellok/tesserae), [tesserae-device-firmware](https://github.com/dmellok/tesserae-device-firmware), [FastEPD](https://github.com/bitbank2/FastEPD). **[meas]** = measured on a MacBook with an M2 Pro, headless Chromium 161. **[calc]** = my arithmetic. **[inf]** = inference. **[unverified]** = not confirmed. Nothing here ran on an E1003.

## Bottom line
1. **Recommended: run the web app in headless Chromium on a home server, stream 1bpp dirty rectangles to the ESP32-S3 over one WebSocket, and send touch back.** Start from a fork of RemoteWebViewServer (MIT), which already does this with JPEG for ESP32 LCDs.
2. Chromium and Wi-Fi are not the bottleneck. Chromium delivered 60 full-size frames/s [meas], and a full UI frame compresses to about 22 KB. The panel manages about 3 updates/s, maybe 4-7 in A2 ([03](03-fast-refresh.md)).
3. Mudita's kit is Android only. Copy its rules, not its code. For a browser, use `@marcomattes/epaper-components` (MIT) for touch controls.
4. Tesserae already supports the E1003 with web dashboards and touch. Try it first: it may be enough, and its source holds measured E1003 facts. It is AGPL-3.0 and sends whole 4bpp frames, not a live stream.

## 1. E-ink design kits

### Mudita Mindful Design (MMD)
- Source: https://github.com/mudita/MMD (Apache-2.0, `MMD/README.md`). Docs: https://zeroheight.com/956ff055a/p/79359a-mudita-mindful-design
- Platform: Android library on Jetpack Compose Material 3 (`MMD/README.md`). **Cannot run in a browser.** All code is under `mmd-core/src/androidMain`.
- Components (22 folders in `components/`): badge, bottom sheet, buttons, cards, checkbox, chips, divider, lazy lists, menus, nav bar, progress, radio, search, slider, snackbar, switch, tabs, text, text field, date/time, tooltip, top app bar.

| Token | Value | Source (under `mmd-core/src/androidMain/kotlin/com/mudita/mmd/`) |
|---|---|---|
| Colour | Every set role is #000 or #FFF | `ColorMMD.kt:26-66` |
| Ripple | Off globally | `ThemeMMD.kt:43` |
| Font | Lato, weight Medium throughout | `TypographyMMD.kt:82-133` |
| Sizes | Headline 28; title 24/20/16; body 20/18/15; label 18/15/14 sp | same |
| Borders | Button, chip, checkbox, switch 2 dp; card 3 dp; tab indicator 3 dp | `ButtonMMD.kt:146`, `CardMMD.kt:227`, `TabsMMD.kt:1358` |
| Button | Radius 8 dp, padding 16x8 dp, no elevation | `ButtonMMD.kt` |
| List scroll | Jumps 4 items per drag, no fling | `LazyMMD.kt:601`, `:147` |
| Spinner | 45 degree steps, not smooth rotation | `CircularProgressIndicatorMMD.kt:107` |

- Written rules (zeroheight):
  - Pure black or white only. Replace grey separators with dotted lines or raster patterns.
  - Always show a visible control for anything that scrolls or swipes; gestures are only a supplement.
  - "Follow the lines": give list cells equal height so scrolling redraws lines in the same place.
  - Tabs switch instantly, without transitions.
- MMD limits animation rather than banning it (`README.md`, best practices). Disabled buttons still use 75% alpha (`ButtonMMD.kt`), which becomes grey: do not copy that.

### Kits that do run in a browser

| Kit | Licence | What it is | Fit |
|---|---|---|---|
| [epaper-components](https://github.com/marcomattes/epaper-components) | MIT | 108 plain custom elements, no dependencies, 12.2 KB gzip CSS. Bans transitions and hover; pressed = invert, disabled = hatch (`README.md:41-82`) | **Best for touch.** Body text is 16 px, so scale it up for 227 ppi |
| [tesserae-mosaic](https://github.com/dmellok/tesserae-mosaic) | MIT | CSS and small script, 5 looks, sizes scale with the panel, 1-bit mode. `signal` is designed for one-bit first | Good for display widgets. Version 0.1.0, very new |
| [trmnl-framework](https://github.com/usetrmnl/trmnl-framework) | MIT code; fonts OFL or CC BY | Mature. 1/2/4-bit variants, dither PNGs, 1-bit borders, pixel fonts, visual tests | Best dither assets and fonts. Built for static screens |

## 2. Getting a web app onto the ESP32-S3

**The ESP32-S3 cannot run Chromium.** It has 512 KB SRAM (https://documentation.espressif.com/esp32-s3_datasheet_en.pdf) plus this board's 8 MB PSRAM and 32 MB flash. The headless Chromium build alone is 210 MB on disk and used 234 MB RSS for one test page [meas].

| Option | Web app? | Verdict |
|---|---|---|
| **Remote Chromium, dirty rectangles** | Yes, unmodified | **Pick.** Needs the server and Wi-Fi up; awake Wi-Fi rules out months of battery life [inf] |
| Screenshot polling (Tesserae, TRMNL/LaraPaper, SenseCraft HTML widget) | Yes | Good for battery and slow data; weak for interaction |
| VNC client on ESP32 | Yes | Only small one-off projects found (e.g. willardharris/KlipperScreenVNC). No 1bpp or e-ink mode control |
| LVGL or ESPHome on device | No | Lowest latency, works offline. LVGL has a 1-bit renderer (`LV_DRAW_SW_SUPPORT_I1`, lv_conf_template.h) |
| JS on device | JSX only, no DOM or CSS | lv_binding_js targets Linux and a simulator, last push 2025-11. `lume-esp` targets the S3 but has 1 star |

### What exists
- **RemoteWebViewServer + Client** (strange-v, MIT). Playwright plus CDP screencast, 32 px tile diff, rectangle merging, WebSocket, touch injection, ack window of 2 frames, full-frame resync (`RemoteWebViewServer/src/deviceManager.ts:59,114-121`, `frameProcessor.ts`, `protocol.ts`, `inputRouter.ts`). About 2,600 lines of TypeScript.
  - Gaps: always encodes JPEG (`frameProcessor.ts:63`), no waveform mode per rectangle, single finger only (`inputRouter.ts:48`). The client draws RGB565 through ESPHome.
  - Its protocol already reserves an LZ4 encoding id (`protocol.ts:49-56`).
- **Tesserae** (AGPL-3.0). E1003 confirmed, including GT911 touch (https://docs.tesserae.ink/compatibility/). Sends 1,314,144-byte 4bpp frames. Also has local tap feedback on the device, and an experimental LVGL mode.

### Bandwidth
- Wi-Fi TCP receive, Espressif: 20 Mbit/s in open air, 73 in a shielded box (https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/wifi-driver/wifi-performance-and-power-save.html).
- RemoteWebView measured about 1.6 MB/s on an S3 with Wi-Fi power save off, and 330 KB/s with it on (`RemoteWebViewClient/README.md:208`). **Turn power save off.**
- Arduino's small default TCP window held one user to 3 Mbit/s; 64 KB gave 22 (https://github.com/espressif/esp-idf/issues/14171). Use ESP-IDF.

Compressed size in bytes of a 9-card test dashboard with one gradient image [meas]:

| 1bpp content | Raw | PackBits | LZ4-HC | Deflate | G4 | G5 |
|---|---|---|---|---|---|---|
| Full screen, threshold | 328,536 | 80,554 | 21,650 | 16,403 | 16,956 | 16,341 |
| Full, Bayer 4x4 | 328,536 | 82,990 | 24,137 | 18,648 | 67,342 | 65,596 |
| Full, Floyd-Steinberg | 328,536 | 95,773 | 38,713 | 32,331 | 61,248 | 60,094 |
| One card, 584x376 | 27,448 | 5,449 | 2,553 | 1,868 | 2,798 | 2,736 |
| Clock, 320x128 | 5,120 | 2,018 | 842 | 512 | 478 | 241 |

- **Pick LZ4**: small on every content type, and there is an official ESP-IDF component (https://components.espressif.com/components/espressif/lz4). G5 (Apache-2.0, `FastEPD/src/Group5.h`) wins on small text but is poor on dither, and its default 512-transition line limit failed on my dotted borders. Decode speed on the S3 is unverified.
- XOR against the previous frame made a scrolled screen larger (32,375 against 21,652 with LZ4) [meas]. Send plain rectangles.
- The IT8951 needs raw pixels, so compression only helps Wi-Fi [calc, 10 MHz SPI from `01-hardware.md`, Wi-Fi at 1.6 MB/s]:

| Region | Wi-Fi, LZ4 | SPI, 1bpp | Then waveform (`03`) |
|---|---|---|---|
| Full screen | 21,650 B = 14 ms | 263 ms | DU about 330-365 ms, or A2 220 ms |
| Card | 2,553 B = 2 ms | 22 ms | same |
| Clock | 842 B = 1 ms | 4 ms | same |

### Capture rate at 1872x1404
- `Page.startScreencast`: 60 fps for PNG and JPEG, moving box and scrolling, p95 gap 18-22 ms [meas]. Use PNG, which is lossless; JPEG adds noise around text that thresholding turns into specks [inf].
- `Page.captureScreenshot`: 33 ms each, even for a small clip [meas], so about 30 fps at best.
- Slower hosts: 33.8 fps PNG at 1280x770 on two cores (https://docs.rs/blinkterm/latest/blinkterm/motion/index.html). Still far above the panel. A Pi or mini PC at full size is unverified.
- Set `maxFramesInFlight: 1` and `sendLastFrame: true` so an ack returns the newest frame (Chromium `Page.pdl`, `startScreencast`).

## 3. Rules for UI that survives 1bpp

**Text**
- Linux Chromium takes antialiasing from fontconfig, not CSS. Launch it with a `FONTCONFIG_FILE` that sets `antialias=false`, `rgba=none`, `hintstyle=hintfull`; Tesserae ships exactly this (`tesserae/app/renderer.py:140-239`). Chromium also forces full hinting when antialiasing is off (`ui/gfx/font_render_params_linux.cc:277-280`).
- `-webkit-font-smoothing: none` works only on macOS, so it is useful for local preview [meas]. `--enable-blink-features=NoFontAntialiasing` exists as a test-only flag; do not rely on it.
- Use weight 500 or more. MMD body text of 18 sp is about 26 px here (18 x 227 / 160) [calc]; go larger for a wall display.
**Pixels**
- Use a 1872x1404 viewport at device scale 1, so one CSS px is one panel px. MMD's 2 dp border is then about 3 px (2 x 227 / 160 = 2.8) [calc].
- Chromium snaps fractional border widths and offsets, but `translateY(.5px)` produced grey edges [meas]. Transform by whole pixels only.
- No shadows, opacity, gradients or blur. Rounded corners and SVG edges stay antialiased, so the server must still threshold.
**Dithering**
- Use a Bayer pattern fixed to the screen grid. One 160x64 change made Floyd-Steinberg alter 605 of 660 tiles elsewhere on the test image; Bayer altered none [meas].
- Allow error diffusion only for still photos, computed once inside their own box. For UI fills, use hatch or dot patterns in CSS.
**Motion**
- Design for about 3 steps/s: `steps()` or discrete state changes, never easing or fades.
- The IT8951 was probed running one waveform at a time (`03`), so animate one thing at a time and keep it in one small rectangle.
- Scroll by page or by whole rows of equal height, with visible buttons.
- Good 1-bit motion: invert on press, a bar that grows, a wipe, a stepped spinner. Moving a solid shape redraws only its edges; moving dithered content redraws everything [inf].

## Recommended architecture
```
web app (any framework + epaper-components, 1872x1404)
  -> headless Chromium on Linux, antialiasing off, CDP screencast PNG
  -> Node server: threshold (Bayer in marked photo boxes) -> 32 px tile diff
     -> union rectangle -> LZ4 -> WebSocket {x,y,w,h,mode,data}
  -> ESP32-S3 (ESP-IDF): 1bpp framebuffer in PSRAM -> SPI -> IT8951 -> ack
  <- touch down/move/up on the same socket -> CDP Input.dispatchTouchEvent
```
1. **Pace by the panel.** The device acks after the waveform ends. The server then diffs the newest frame against the last one sent and drops everything in between.
2. **Pick the mode on the server.** DU for normal changes, GC16 when idle to clear ghosting, A2 only if a test on your unit looks acceptable.
3. **Echo touch locally.** The server sends button rectangles; the ESP32 inverts one on touch-down without waiting for the network. Tesserae does a version of this (`tesserae-device-firmware/src/overlay.h`). Add it in phase 2.
4. **Plan for loss.** Keep the last frame on screen, show an offline badge, and request a full frame on reconnect.

**Change this choice if** you need offline use or battery life (LVGL/ESPHome, or Tesserae), or real 60 Hz (different hardware: a Glider-class board with a small Linux host running Chromium in kiosk mode, see [02](02-modos.md); the web app carries over).

**Test first, in this order**
1. A2 against DU on your panel at the correct forced temperature. Tesserae forced 14 C and measured DU at 1.07-1.33 s; its native UI uses 24 C (`it8951_gray.c:86-93,684-780`, `boards/seeed_reterminal_e1003.h:177-196`).
2. End-to-end touch-to-ink latency. Nobody has published it for this design; the waveform should dominate [inf].
3. Crisp-text fontconfig and capture rate on your actual Linux server.
