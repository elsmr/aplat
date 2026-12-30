---
name: aplat-dashboard
description: How to make, look at and share a dashboard for Aplat on your own computer, without a server. The files of the package, connections and choices, made-up data, and the commands that make it, show it and take a picture of it. Use when a folder has a package.json with a field "aplat", or when someone wants a new dashboard for their e-ink screen.
---

# A dashboard for Aplat

A small web page for an e-ink screen on a wall, always on, in black and white. People look at it for a second while they walk by. Nothing is built: the files in its folder are what runs. What stands in `devDependencies` is only the command `aplat`, for whoever makes it. How it has to look is in the skill `e-ink-pages`, what is in the files in `files.md`.

## Way of working

1. `npm create @elsmr/aplat@latest <name>` makes a new one, `npx @elsmr/aplat dashboard get month` takes one that comes with Aplat, and `npx @elsmr/aplat dashboard get <address>` one from a public repository. Then `npm install` in its folder. With pnpm it is `pnpm` instead of `npm` and `npm run`. Start from the one that is nearest: today, morning, week, month, time, glance, cook, desk, energy, film, photo and frame each have few lines.
2. `npm run dev` shows it as on the screen and follows every save. It says its address and everything that is wrong. It goes on until it is ended, so start it in the background. While it runs, `/kit/blocks.js` at that address has all blocks, each with a comment that says what it takes: read those of the ones that you use.
3. `npx @elsmr/aplat dashboard picture` writes `.aplat/picture.png` and says what is too small, cut off or broken. **Look at the picture** as if you walk by, and make it better. What do you see first?
4. Look at it with `--state empty`, `many`, `long` and `away` too, and on two screens at least: `--on trmnl` is small and cannot be touched. `--at 07:30` is another time of day.

## Data

There is only made-up data here: a home that does not exist, where everything can be pressed. `npx @elsmr/aplat connection list` has the apps and actions that it knows, and `npx @elsmr/aplat connection try calendar list_events` shows an answer: look at that before you write code that reads it. For an action that it does not know the page gets `null`, and the terminal of `npm run dev` says so. Never write data into the page to make up for that, or the real data of a home cannot take its place.
