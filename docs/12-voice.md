# Talking to the screen

Speaking instead of typing works in the server and on the pretend screen, see "Speaking instead of typing" and "What the two say" at the end. The microphone was tried on the device with a program of its own, see "Trying the microphone". The firmware that sends its sound to the server is written and builds, and **has not run on the device**. The rest is research from 27 December 2026. **[read]** in the source or the schematic, **[others]** someone did it on an E1003, **[calc]** calculated.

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

## Speaking instead of typing

The keyboard has a key with a microphone when the screen has one and the model is there. It is not there for a password, an address or a number. One tap: "Listening". The words appear where the cursor is, about once a second. What may still change has a thin line under it. It stops when no word came for 2 seconds, however loud the room is, by a tap, and when someone leaves the field or the page. There is no longest time. One tap takes all of it back.

- **The model** is Parakeet Ultra, 402 MB, CC BY 4.0. It knows 25 languages, Dutch, French and English among them, and runs on the processor, in WebAssembly, so nothing has to be installed. `node src/voice/files.ts <your screens.json>` in `server/` fetches it, once. Without it there is no key.
- **The words that a field knows** (its `<datalist>`) help. In a sentence a known name wins from one that sounds like it. Something short, up to 4 words, is heard once more, and then only the known names and the words in them can come out: one that is nearly as likely as what was heard first is taken, and what else it may have been stands above the keys, one tap away (`chosen` in `known.ts`). Trial of 100 single words, two Mac voices at the levels of the wall (voice -53 and -56 dB, room -75 and -73): 44 right and 17 one tap away, where it was 27. Of 43 other words that were heard right none was pushed out. In a field that knows only a word that sounds nearly the same it can happen: "room" became "rum" in 2 of 23.
- **Why this model.** 31 short lines in Dutch, French and English, spoken by the voices of a Mac, on 4 threads of an M2 Pro, 28 December 2026. Of real voices only one was tried since, and he was content.

  | Model | Download | Words right: clean, soft, very noisy | Time |
  |---|---|---|---|
  | Parakeet Ultra | 402 MB | 82, 75, 48 % | 0.6 s |
  | the same, with known words | | 87, 83, 52 % | 0.6 s |
  | Parakeet Redux, with known words | 208 MB | 76, 67, 53 % | 0.5 s |
  | Cohere Transcribe 2 nano | 550 MB | 86, 75, 55 % | 0.6 s |
  | Whisper small | 250 MB | 78, 64 %, not tried | 2.8 s |

- **One way in:** `openSpeech(folder).hear(sound, words)` in `server/src/voice/speech.ts` turns sound into words, each with its time, and knows nothing of screens. `stream.ts` beside it asks that once a second for what came after the last pause, so a long text costs no more per second than a short one.
- **A page hears `input` only when words are sure**, as if they were typed. What may still change is in the field with a thin line under it. A page may draw itself anew at any moment, also with another field in the place of the first: the keyboard looks at what the field has before each change, and writes all of it again when it is something else (`server/test/spoken.ts`).
- **The sound is nowhere but in memory.** It is not in a file and not in the log, and neither is the text.

## What the two say

For the firmware. Numbers are little endian. `HMAC` is HMAC-SHA256 with the key of the screen, as for the proofs.

| # | From | Name | Fields |
|---|---|---|---|
| 22 | screen | has a microphone | nothing. Once, after the welcome |
| 26 | server | listen, and go on | listening u32, turn u32, proof 16 bytes |
| 27 | server | enough | listening u32 |
| 23 | screen | sound | listening u32, count u32, sealed sound, tag 16 bytes |

1. **The key** of a connection is all 32 bytes of `HMAC("voice" + server nonce + screen nonce)`, with the nonces of the challenge and the hello of this connection. So each connection has another one, and it is never sent.
2. **Sound** is 16 000 samples a second, one channel, i16. A piece has at most 8000 samples; 1600 (0.1 s, 3225 bytes with all around it) is good.
3. **Sealed** with AES-256-GCM. The nonce is 12 bytes: count u32, then eight zeros. The additional data is the 9 bytes in front: 23, listening, count. The tag is 16 bytes.
4. **`count` starts at 0 with each connection and goes up by one with each piece**, also when a new listening starts. It never starts again within a connection: the same count twice with one key would give the sound away. The server refuses a count that is not higher than the last. Numbers may be missing: a screen that cannot send throws sound away, and the listening goes on.
5. **The proof** of a 26 is the first 16 bytes of HMAC-SHA256 with the key of the connection over `"listen"` and the 9 bytes in front: 26, listening, turn. `turn` goes up by one with each 26 of a connection. The screen ignores a 26 with a wrong proof, or with a turn that is not higher than the last. So nobody else on the network can turn the microphone on, or keep it on.
6. **A listening begins** with a 26 whose `listening` is higher than any before on this connection, and only when a finger was on the glass in the last 2 seconds. Else the screen ignores it. It takes the place of one that goes on.
7. **It goes on for 2 seconds after each 26** with the same `listening`. The server sends one every 0.7 seconds. When none comes the screen takes the power off the microphone by itself, and that listening is over for good, which it tells with a piece without samples. It also ends at a 27, and with the connection. There is no longest time.
8. A piece without samples (only the tag) says that it hears nothing more, or that the microphone does not work.
9. The LED is on for exactly as long as the microphone has power.

To test it: with key `01` × 32, server nonce `02` × 32 and screen nonce `03` × 32 the key of the connection is `cf86e564fa8d2e2057ccd6c36a6e65543880666b2614b6812b6475da4aaab989`. The samples 1, -2, 3 as piece 7 of listening 5 are the message `1705000000070000008da6dbd773aaff77eddf3abc432d8349004a7fce9d1f`. Turn 7 of listening 5 is `1a0500000007000000f79baab5d7017df75f2ea40f989e33bb`.

## Trying the microphone

**It understands someone up to 3 m away.** Tried on the glass on 28 December 2026, one take of ten seconds each:

| From | Clock | Voice, room | Between them | What was understood |
|---|---|---|---|---|
| 1 m, Dutch | slow | -28, -49 dB | 21 dB | "Voeg melk en gehak toe aan de boodschappenlijst." |
| 1 m, English | slow | -23, -50 dB | 27 dB | all right |
| 3 m, Dutch | slow | -30, -47 dB | 17 dB | "Boeg melk en gehactoe aan de boodschaplijst." |
| 1 m, Dutch | fast | -24, -53 dB | 29 dB | "Voeg melk een gehak toe aan de boodschappenlijst." |

The firmware uses the slow clock. One take of the fast one is too little to say that it is better.

`mic` makes everything 30 dB louder before it sends it, the firmware does not: there a voice at 1 m is at about -58 dB. The server makes it louder for the model. "Gehakt toe" sounds the same as "gehak toe", so a `t` or `d` at the end of a word that the field knows comes back when the next word begins with it.

The program `mic` uses neither the display nor the Wi-Fi, so the page stays on the glass and stands still meanwhile. It comes as an update over Wi-Fi and never passes its trial (docs/08), so the version before is back after the green button, after a crash, and after five minutes in any case. To hear it the screen has to be on USB; without that the program is of no use.

In bash, in `firmware/`, with `SETTINGS` and `hall` as in docs/08:

```sh
node hear.ts $SETTINGS.speech                 # in a second terminal, first: opening the port can restart the screen
SIGN=$SETTINGS.firmware ./run mic
curl -X POST http://127.0.0.1:4180/api/screens/hall/update
```

After `READY`, press the left button and speak for ten seconds, from 0.5, 1 and 3 m. The light is on meanwhile. The right button does the same with the fast clock of the microphone. `hear.ts` says how loud the voice and the room were, what was understood, and plays it. It keeps nothing. Press green at the end.

| What to look at | Then |
|---|---|
| Which clock has more between voice and room | `SPEED` in `firmware/src/bin/screen.rs` |
| The first pieces are much louder than the rest | the microphone thumps when it gets power: -20, -50, -50, -70 and -76 dB in the first five tenths of a second. The firmware leaves out only the first. Leaving out 0.3 s made more words wrong when someone speaks at once: 44 of 126, against 23 |
| `Err(NoSound)`, or everything at the same level | wrong pin, side or clock |
| 1 m is not understood | speaking to a screen on the wall makes no sense, stop here |

It needs no gain in the firmware: samples of 16 bits are fine enough, and the server makes them louder. Without that, 380 words were wrong where it is 343 with it (made-up sound with the levels of the glass).

Without a cable, only the whole firmware can show it: as a trial version of `screen`, with the server that listens. The log of the server then has a line like `Listened, voice -58 dB, room -79 dB` for each time, and the field has the text.
