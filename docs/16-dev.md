# A dashboard in an ordinary browser

Tried on 29 December 2026 (INK-162): does a page look in a browser as on the glass, without the Aplat server and without Electron? **[m]** measured on a Mac, in the Chromium of Electron 45 as the browser, **[r]** read in the source, **[not tried]**.

**In short: yes.** The page runs in a frame of the size of the screen, and a filter makes black and white of it with the rounding of the server. Pixel for pixel it is the picture that the server draws.

The 12 examples of the kit on the three screens of the emulator, and Home on the E1003, against the drawing of the server [m]:

| | Pixels that differ |
|---|---|
| `zoom: 1 / devicePixelRatio` on the frame, on a monitor with 1 or 2 dots per pixel | **at most 8**, mostly none |
| `transform: scale()` in its place, with 2 dots | 0 to 2.6 %: stems and lines are a pixel off, so not this |
| The four greys of a photo on the E1003 | 9 of 2.6 million, in 1 of 4 pages |

`zoom` works because the page then finds a monitor with one dot per pixel, as on the server, and lays itself out for that.

## What is different, and does it matter?

| On the glass | In the browser | For who makes a page |
|---|---|---|
| 1872 x 1404 dots | does not fit on many monitors. Made smaller after the filter, it stays the same page with softer edges [m] | judge thin lines and small text at full size |
| About three changes a second, traces, a flash | all at once and clean: a page cannot read the pixels of a frame, so the emulator cannot have them [r] | **matters.** What moves looks fine here and is not. The rules say so, and the server shows it |
| A photo is dots first and turns grey when it is calm | grey at once | no |
| Paper and ink are greys | the filter gives them the colours of `devices/` | no |
| Aplat gives each page a keyboard, lists that turn, and holding | not there by itself: `aplat dev` has to add the same files of `kit/` | **matters**, so it does |
| Letters are drawn by the computer of Aplat, often Linux | by that of the person | a pixel here and there **[not tried]** |
| Chromium | Firefox and Safari may treat `zoom` on a frame in another way **[not tried]** | use Chrome or Edge to judge pixels |

Pressing works: a press in the frame arrives at the right dot of the page [m]. Hot reload and Demo data are not part of this trial.
