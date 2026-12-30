# Aplat

An aplat is one solid, flat area of ink. Aplat makes dashboards for e-ink screens at home: an agent builds them, your screens show them. Look at brand.png first.

## Logo

A sheet of paper lying on a flat area of ink: you see the paper only because the ink stops. `<Logo />` is the mark with the name, `markOnly` is for places under 60 px wide. The files are in `logo/`.

- One colour, that of the text around it: black on grey and white, white on dark.
- Keep free space around it, at least half the height of the mark. Never turn it, round its corners or put it in a box.
- Its letters are Schibsted Grotesk. Nothing else is.

## What makes it recognisable

- **A light grey page, like the wall.** What you can fill in or choose is white on it. Every grey is one that an e-ink screen can show.
- **Black is for screens, for the main button and for what is chosen.** Nothing else is a black area. The usual actions have a thin edge, and quiet ones are only words.
- **One icon for one thing,** beside its word. Alone only where everybody knows it, and a screen reader still hears the word.
- **Words about a thing are a tag:** "Built in", "Untested". What a control says by itself gets no sentence beside it.
- **The screens are the picture.** Drawn to scale, with their real housing and what they really show, large, and first on the page. A dashboard without its housing is only its glass.
- **One typeface,** Special Gothic: 650 for titles, names and buttons, regular for the rest. Quiet text is grey, and hardly smaller.
- **Space groups things.** Thin lines only between rows. Corners are nearly square, and only what floats has a shadow.

## On pages where people work

- The title says what it is, tags beside it how it is, and at the end of that line stands what one can do. Then the thing itself.
- Say what is true now in plain words: "On Kitchen now", "This needs Norish".
- Looking at a dashboard, choosing for it and building it are three pages. What one of them needs is asked there.

## In dark

The page is dark grey, fields are lighter than it, and the main button is white. Screens stay as they are: paper does not turn dark.

## From page to page

1. What is on both pages moves: a screen, or the picture of a dashboard. Give both the same `moves`.
2. All the rest fades, and the line on top stays where it is.
3. Moving takes `--kit-enter` (420 ms), fading `--kit-base` (220 ms), both with `--kit-ease`. In a list of apps only the rows move.
4. Going back is the same way in reverse. What you come from has to be in sight, so scroll to it first.
5. A part of a dashboard that changed turns black once and is there, as on e-ink. Someone who wants less motion gets none of this.

## Never

- Drawings around a dashboard, or where there is nothing yet. They belong on a dashboard, and the cat only on Home.
- A black bar, a coloured button, a box in a box. Colour only says that something failed.
- Capitals for labels, dots between facts, arrows after links.
