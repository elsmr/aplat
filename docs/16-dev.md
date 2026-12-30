# A dashboard in an ordinary browser

Tried on 29 December 2026: does a page look in a browser as on the glass, without the Aplat server and without Electron? **[m]** measured on a Mac in the Chromium 156 of Electron 45, **[r]** read, **[not tried]**. What came of it is [`aplat dev`](../cli/README.md).

**In short: yes, with the emulator and all.** The page runs in a frame of the size of the screen. The browser draws that frame into a canvas, and from there the pixels go to the [emulator](../packages/eink-emulator/README.md): delay, traces and flash as on the pretend screen of the server.

| Against the drawing of the server, on the E1003 | Pixels that differ [m] |
|---|---|
| The frame in a canvas (`drawElementImage`): 12 examples and Home, 1 and 2 pixels of the monitor for each dot | 0 to 3, cook 18, film 830 of 2.6 million |
| The frame behind an SVG filter: the same, and on the TRMNL and the Kindle | at most 8 |
| The frame made smaller with `transform` and not with `zoom` | up to 2.6 %, so not this |

From a press to pixels for the emulator: 10 to 29 ms [m]. Also right in the canvas: shadow DOM, lists that are scrolled, what is typed, the keyboard, photos and their greys [m].

- **Chrome and Edge draw a frame into a canvas since 157** (November 2026), without a flag [r]. Measured with the flag of 156, **not tried in the released browser**. `aplat dev` looks whether the browser can do it, not what it is called.
- **Firefox and Safari cannot.** There the page is behind the filter: the same dots and greys, but every change is there at once and leaves no trace. **Not tried in the released browser.** If `zoom` does not reach into a frame there, letters are a pixel off.
- Chromium 156 draws a canvas inside the page at the wrong place. `cli/page/draw.js` looks for that fault, and only then each canvas gets `translate: 0px`, which moves nothing and repairs it.
- One dot is a whole number of pixels where the monitor has room for that. On a smaller one the glass is made smaller: judge thin lines and photos on a larger one.
- The letters are drawn by the computer in front of you, and on a screen by that of Aplat, often Linux: a pixel here and there **[not tried]**.
- `aplat dashboard picture` starts a Chrome, Edge or Chromium that is there. Tried with the Electron of the tests, **not with a real one**.
