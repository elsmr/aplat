# Talking to the screen

Research only, 27 December 2026. Nothing here ran on our device. **[read]** in the source or the schematic, **[others]** someone did it on an E1003, **[calc]** calculated.

**In short: yes, it can.** Someone already talks to Home Assistant through the microphone of an E1003. For us the shortest way is: hold a button, the screen sends the sound to our server, our server gives it to Home Assistant, and the answer comes back as text on the glass. No wake word, so it listens only while a finger is on the button.

## The microphone

- One PDM microphone, on the side of the glass or the back: the schematic has places for both and only one is fitted (SCH p8, U18; U17 is crossed out). Data GPIO41, clock GPIO42, power GPIO38 [read]. It is the left channel (L/R to ground).
- It works with ESPHome, pressed to talk, made 4 times louder and with the gain of Home Assistant at its most: [joenivl/ink](https://github.com/joenivl/ink/blob/4b62da6bdea3d91a745d43a6dc41704abc730afb/esphome/ink-kalender.yaml) [others]. So it is quiet. How far away it still understands someone, nobody says. Older posts that it cannot work are from before that.
- In Rust: `esp-hal` 1.3 has `I2s::new_pdm`, and the S3 turns PDM into normal samples by itself, only on I2S0 [read]. We do not use I2S0 yet. Whether that part of esp-hal works on an S3 has not been tried by us.

## What Home Assistant needs

Assist takes 16 kHz, 16 bit, mono: 32 kB a second, next to nothing for our Wi-Fi [calc]. Three ways in:

| Way | What it takes | For us |
|---|---|---|
| **`assist_pipeline/run` over the WebSocket that our server has open** ([docs](https://developers.home-assistant.io/docs/voice/pipelines/)) | Our token, nothing to install. From `stt` to `intent`: sound in, text of the question and of the answer out | **Best.** The screen only sends sound. Our server also knows the page, and can show the answer |
| ESPHome's own protocol, as its `voice_assistant` does | The screen acts as an ESPHome device, with a second connection and its encryption | Only if we want timers and announcements of Assist too |
| Wyoming satellite | An extra program | No. Its maker stopped it, and a [draft](https://github.com/home-assistant/core/pull/197779) removes it from Home Assistant in 2027.7. Wyoming stays for speech to text |

Home Assistant itself needs something that turns speech into text. At home: Speech-to-Phrase, under a second on a small computer but only for fixed sentences, or Whisper, for anything, about 8 seconds on a Raspberry Pi 4 and under one on an Intel NUC ([docs](https://www.home-assistant.io/voice_control/voice_remote_local_assistant/)). Or the cloud of Nabu Casa. **Which one is there at home, I did not look up.**

## When it listens

| | Good | Bad |
|---|---|---|
| **While a button is held** | Nothing to train, no false alarms, no memory, and it is clear when it listens | One hand has to be free |
| Wake word on the ESP32-S3 | Sound leaves the device only after the word | microWakeWord needs about 26 kB for the model "Okay Nabu" ([its file](https://github.com/esphome/micro-wake-word-models/blob/main/models/v2/okay_nabu.json)) plus code for it in C++ that we would have to build into Rust. ESPHome warns of crashes when much else runs. We have the radio, the ink and no PSRAM in use. It listens all day, so not on a battery |
| Wake word on the server | Little work: `start_stage: wake_word` | The kitchen is sent over Wi-Fi all day. No |

## The answer

There is no speaker, only a buzzer. So the question appears as it was understood, and the answer below it as text, over the page like a message and gone after a minute. That also shows at once when it misheard.

## Privacy

- **How one sees that it listens:** a large "Listening" on the glass, and the LED (GPIO16, on when low). The ink needs about 0.3 s, so the LED comes first. Both are done by the program: they prove nothing if the program is wrong.
- **That it is really off:** a switch (U12, TPS22916) cuts the power of the microphone, and a resistor holds that switch open when nobody drives it (R250). The bridge around it (R108) is not fitted [read]. Our firmware holds it off, also asleep. **Proof with a multimeter: test point TP14 has the voltage of the microphone.** It must be 0 V, and 3.3 V only while the button is held.
- The server keeps no sound. Home Assistant can keep recordings if someone switches that on for debugging (`debug_recording_dir`).
- The connection from the screen to our server is **not encrypted** today, only signed in. Lamps may travel like that, a voice should not. This has to be solved before the first real use.

## One evening

1. **Does it hear well enough?** (1 h, no firmware of ours.) Install Seeed's `MicRecordToSD` with a card, or a program of ours that writes ten seconds to the USB log. Speak from 0.5, 1 and 3 m and listen to it. If 1 m is not clear, stop here.
2. **Does Home Assistant understand it?** (30 min, on the Mac.) Send that file to `assist_pipeline/run` from `stt` to `intent`, with "turn on the kitchen lamp".
3. **Then decide.** What is left: a program part for I2S, one new message for sound, the page for question and answer, and encryption. Days, not an evening.
