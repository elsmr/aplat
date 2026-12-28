# When the screen wakes

One model for all screens. Nothing here was measured by us: **[board]** someone measured an E1003, **[sheet]** the maker's table, **[calc]** calculated, **[code]** read in the source. Currents are for comparing. Say nothing to users about how long a battery lasts before the final build was measured.

**In short:** the server says with every answer when to come back and what the screen may do alone until then. Time and all that is known ahead need no connection. What is urgent needs an ear, and the best one is Wi-Fi that stays joined and sleeps between beacons. On a cable nothing changes, except that the screen draws its clock itself.

## 1. Four kinds of news

| Kind | Examples | How it gets there | How the server knows |
|---|---|---|---|
| Passes by itself | clock, countdown | The screen draws it | `clock` and `countdown` mark themselves, already so |
| Known ahead | next appointment, bins, the date | Drawn before, sent with its moment, the screen turns to it alone | The kit runs `draw` for every coming minute with the answers of now, and tells where the page differs. If `asks` differs too, new data is needed then |
| Slow | weather, groceries | With the next connection | `every` in `asks`: how old an answer may be. Agents write it already |
| Urgent | doorbell, a message | At once | It is a message and covers the page |

So an agent writes nothing new. Someone else dims a lamp: `every` is 30 to 60 seconds there, so it is sent at once where there is an ear, together with what else waits. A page that is not made with the kit has only slow news and messages.

## 2. The server decides the next moment

A new message `rest`: come back at this moment, keep the ear or not, turn to stored page n at moment t. It is the earliest of: data that a known change needs, `every` of what is shown while someone is home and awake, 4 hours. Before people get up or come home it is that moment. After a start the screen tries to connect twice before it sleeps, so that someone who sets it up sees what happens. When Aplat is not there it searches for it (docs/10), which keeps the radio on for 35 s, about 1.2 mAh at 120 mA [calc]. So on a battery it does that four times in the first half hour and then once an hour. A TRMNL or Kindle gets the same moment as its `refresh_rate`, which is fixed today (`picture.ts`).

A made up weekday, `node docs/11-simulation.mjs`: 11 known changes, 48 slow, 70 of lamps and doors, 4 urgent. Late in minutes, average / worst, while someone is home and awake:

| | Connections | Known | Slow | Lamps | Urgent | Time with something old on the page |
|---|---|---|---|---|---|---|
| Every 5 min | 286 | 2 / 4 | 2 / 5 | 2 / 5 | 2 / 4 | 33 % |
| Every 15 min, today | 96 | 7 / 14 | 7 / 15 | 7 / 15 | 7 / 14 | 67 % |
| Server decides, 15 min | **38** | **0 / 0** | 7 / 14 | 8 / 15 | 9 / 13 | 73 % |
| Server decides, 30 min | **22** | **0 / 0** | 16 / 29 | 15 / 30 | 20 / 25 | 86 % |
| With an ear | 1 that stays | 0 / 0 | below 1 | below 1 | below 1 | about 0 % |

- The same freshness costs 60 % fewer connections, but no schedule makes a doorbell come in time. A screen without an ear should not show lamps at all.
- **When the ear pays [calc]:** it takes as much as one connection every 3 to 8 minutes (3.3 to 10 s at 120 mA, assumed). Whoever wants news within 5 minutes should keep the ear; else hang up.

## 3. Ears for urgent news

| Ear | Late at worst | Current of the ESP32-S3 | What one needs | Rust today |
|---|---|---|---|---|
| **Joined, asleep between beacons** | 0.1 to 0.3 s | 2.45 mA at DTIM 1, 1.33 at 3 [[sheet](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/low-power-mode/low-power-mode-wifi.html)] | nothing; the router sets DTIM | `Minimum` and light sleep, tried by its makers on an S3 for 100 s ([6708](https://github.com/esp-rs/esp-hal/pull/6708)) |
| The same, every 10th beacon | 1 s | about 0.9 mA [sheet, for DTIM 10] | nothing, but broadcasts get lost, so ARP too | `Maximum`, `with_listen_interval(10)` |
| Bluetooth LE | 1 to 2 s, then 1 to 3 s to join | 3.3 mA asleep without a 32 kHz crystal at the ESP32 [[sheet](https://github.com/espressif/esp-idf/blob/master/examples/bluetooth/nimble/power_save/README.md)] | an ESPHome proxy that can connect; Shelly's cannot | `trouble` and esp-radio, not tried |
| ESP-NOW | 1 s, then 1 to 3 s to join | about 4.4 mA: 50 ms per second at 88 mA [calc] | a small box of ours near the screen | sending and receiving, but no wake window [code] |
| Buttons only | until someone presses | 0.17 mA for the whole board [[board](https://github.com/dmellok/tesserae/issues/327)] | nothing | works, `board::sleep` |
| Any touch | the same | 5.5 mA for the whole board [board] | nothing | works |

**Choice: joined Wi-Fi.** Bluetooth and ESP-NOW take more here, need another device, and still have to join afterwards. **Touch costs twice what the ear does**, so on a battery a button wakes the screen and touch listens for a minute after that. What each pin does in deep sleep is in [01, part 7](01-hardware.md).

**Radio sleep drops us off the network after 35 s.** esp-radio 1.0.0-rc.0 is still the newest, and no issue there describes it. New in the code: esp-radio always sets the head start before a beacon for light sleep (`wifi/sleep.rs:74`). At a highest clock of 240 MHz the library then takes 80 instead of its own 3000; for a chip that does not sleep it has another function, which sets 135 (disassembled `libpp.a`). Try in this order, ten minutes each:
1. Call `esp_wifi_internal_update_modem_sleep_default_params()` once after `WifiController::new`. One line.
2. If that is not enough, 3000 instead of 135, as in ESP-IDF without that option (`06-energy.md`).
3. With real light sleep, because then esp-radio measures the head start itself. That is the way its makers tried.

## 4. What the glass costs

- **A tick** wakes the display chip (22 ms), the panel voltage (150 ms) and moves ink for about 0.3 s. Then the voltage stays on for 20 s: of every minute with a clock, a third. **After a tick of its own the screen should rest at once**; the 20 s are for people who touch it.
- **The chip in standby** (`hc/standby`, e97a5ac, not merged) keeps its memory. Its current is unknown, Waveshare's board suggests up to 30 mA. That would be more than ear and touch together, so **measure it first**: it decides whether a battery screen can have a clock at all. Switched off, the chip forgets the page and needs 0.6 s and all pixels again.
- **Seconds never on a battery**, minutes only while someone is home and awake. Else the clock goes away; a wrong time is worse than none.
- **Putting changes together:** on a battery, what is not urgent waits for the next minute, so the panel wakes once. On a cable nothing waits.

## 5. Which screen does what

| | Cable (E1003) | Battery with an ear | Battery without | Fetches pictures (TRMNL, Kindle) |
|---|---|---|---|---|
| Between news | listens all the time | sleeps between beacons | deep sleep | its own sleep |
| Clock | on the second, by itself | on the minute, by itself | on the minute or none | none |
| Known ahead | at once | on the minute, by itself | on the minute, by itself | at the next fetch, which the server puts there |
| Slow | at once | within a minute | 15 to 30 min, 4 h when nobody looks | the same |
| Lamps, doors | at once | within a minute | not shown | not shown |
| Doorbell, message | at once | below 1 s | next connection | next fetch |
| Touch | at once | after a button, for a minute | after a button, 1 to 3 s | no |

## 6. The clock, built first

**Who owns which pixels.** The server draws the page without the digits, the screen puts its digits on everything that it loads. So a minute that passes changes nothing for the server, and there is no moment at which both draw.
- The server says `runs`, with the name of the parts that the screen has stored. From then on its areas have an empty place there. The screen draws the digits, now and at every tick.
- It takes them back before it sends anything else, as soon as something around the digits changes, the text gets longer or shorter, or the page shows another time than the screen would. Then it draws that place itself, as today.
- After a dropout it takes that place as unknown and draws it again.

On a cable this saves almost nothing on the wire. It is still worth it: the clock is right during a dropout, and all screens work the same way.

**The clock chip leads.** The screen reads the second at which the chip turns, every hour, and follows it. It tells the server that time, how long ago the chip was set, and the temperature. The server writes the difference and how often the chip has to be set to stay within half a second. The screen sets it only when it is off by more than that. A usual crystal is up to 30 ppm off at room temperature ([NXP](https://www.nxp.com/docs/en/application-note/AN10652.pdf)): 2.6 s a day, so about every 5 hours. **The PCF8563 has no register to correct itself** ([NXP, table 1](https://www.nxp.com/docs/en/user-guide/UM10301.pdf)); if it matters, the screen can calculate the correction.

## Not verified

The simulated day, all currents on our board, DTIM of the router at home, and whether the ESP32 of the E1003 has a 32 kHz crystal.

**Next:** the clock (now), the three tries for the radio (30 minutes with the device), a USB meter for the display chip, `rest` with pages for later moments.
