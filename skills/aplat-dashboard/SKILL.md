---
name: aplat-dashboard
description: How to make, look at and share a dashboard for Aplat on your own computer, without a server. The files of the package, connections and choices, made-up data, and the commands aplat create, get, dev and picture. Use when a folder has a package.json with a field "aplat", or when someone wants a new dashboard for their e-ink screen.
---

# A dashboard for Aplat

A small web page for an e-ink screen on a wall, always on, in black and white. People look at it for a second while they walk by. Nothing is built or installed: the files in its folder are what runs. How it has to look is in the skill `e-ink-pages`, what is in the files in `files.md`.

## Way of working

1. `aplat dashboard create <name>` makes a new one, `aplat dashboard get month` takes one that comes with Aplat, and `aplat dashboard get <address>` one from a public repository. Start from the one that is nearest: today, morning, week, month, time, glance, cook, desk, energy, film, photo and frame each have few lines.
2. `aplat dev` shows it as on the screen and follows every save. It says its address and everything that is wrong. It goes on until it is ended, so start it in the background. While it runs, `/kit/blocks.js` at that address has all blocks, each with a comment that says what it takes: read those of the ones that you use.
3. `aplat dashboard picture` writes `.aplat/picture.png` and says what is too small, cut off or broken. **Look at the picture** as if you walk by, and make it better. What do you see first?
4. Look at it with `--state empty`, `many`, `long` and `away` too, and on two screens at least: `--on trmnl` is small and cannot be touched. `--at 07:30` is another time of day.

## Data

There is only made-up data here: a home that does not exist, where everything can be pressed. `aplat connection list` has the apps and actions that it knows, and `aplat connection try calendar list_events` shows an answer: look at that before you write code that reads it. For an action that it does not know the page gets `null`, and `aplat dev` says so. Never write data into the page to make up for that, or the real data of a home cannot take its place.
