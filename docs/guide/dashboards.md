# Dashboards

**Dashboards**, at the top of Aplat, has all of yours, on a screen or not. A tag says who made each: it came with Aplat, you made it, or somebody else did.

## Install one that is ready

Press **Install**. These come with Aplat. For one of somebody else, see [Share](share.md).

| Example | Shows | Needs |
|---|---|---|
| **Home** | what matters now, and every room | Home Assistant, and Norish for food |
| **Time**, **Month**, **Photo** | the time, the month, your own pictures | nothing. For Photo, add yours at **Configure** |
| **Today** | what is still to come today and tomorrow | a calendar |
| **Our week** | a row for each of you, and who cooks | a calendar, Norish |
| **Out the door** | everyone's morning, counting down to the bus | a calendar, Home Assistant, Open-Meteo, BVG (Berlin) |
| **Dinner in time** | tonight's recipe, step by step | Norish |
| **Only when it matters** | a clock, until something in the house needs you | Home Assistant |
| **Sun and power** | what the roof makes and the house uses | Home Assistant, aWATTar (Germany) |
| **On this day** | a photo of yours from an earlier year | Immich |
| **At my desk** | the next meeting, and who waits for you | Google Calendar, GitHub, Linear |
| **Film night** | new films and episodes, to start on the TV | Skoop, which is not public yet |

Then you see it large, as it is on your screen, and you can press on it. Below it you choose:

- **Live:** your real data, and what you press happens for real.
- **Demo:** a home that does not exist. Press what you like, nothing real happens. It begins in Demo while an app is missing that it cannot do without.
- **the kind of screen** to see it on.
- **"On 1 screen":** where it is now, and a way to put it on another. What was on that screen stays on it too, one press of a button away.

![The dashboard Home in Demo](pictures/home.png)

On a real screen it is always live.

## Configure

**Configure** has what you can choose, like "A week starts on" or "Calendars", the apps that it uses, and your scenes. What you choose counts at once, on every screen that shows it.

![Configure Month: its choices, and its changes](pictures/configure.png)

## Go back

At the bottom of **Configure**, "Your changes" has all that changed, with the newest on top and who did it. Press **Go back** at an older one. That is a change too, so you can undo it.

A new version that does not work never takes the place of one that does. The screen then keeps the old one, and Aplat says what is wrong.

**Delete** and **Make a copy** are behind the three dots of a dashboard. What you deleted is at the bottom of **Install**, to put back.

## Make your own

Do you have a coding agent, a program that writes software for you, like Claude Code? It can make a dashboard in your Aplat. Aplat has none of its own.

Press **Create** for a new one, or **Build** at one that you have.

1. Press **Copy for your agent**. That makes a key for it, and copies all that it has to know. You see the key only now.
2. Paste it to your agent, and say at the end what you want.
3. Watch it here: what it does, and what comes of it.
4. Ask it to put the dashboard on a screen, or do that yourself.

![The page Create, with the words for an agent and the steps](pictures/agent.png)

While it works, nothing in your home changes: a lamp that it presses is only pretended. When an agent changed a dashboard that is on a screen, the screen keeps the version before, until you press **Show this one** or your agent puts it there.

### On your computer

Do you want to keep a dashboard in Git, or [share it](share.md)? Then make it in a folder, with your own tools or your agent. You see every save at once.

At the bottom of **Create** or **Build**, press **Make it on your computer**. That page has the commands to type. They need [Node](https://nodejs.org) 24.2 or newer, and install nothing outside the folder:

```sh
pnpm create aplat my-dashboard
cd my-dashboard && pnpm install
pnpm dev
pnpm push
```

`pnpm dev` shows it as on the screen, and `pnpm push` puts it in your Aplat. The first time that asks where your Aplat is, and your browser asks whether that is you. With npm it is `npm create aplat@latest my-dashboard`, `npm install`, `npm run dev` and `npm run push`.

What you push is on the screens that have that dashboard at once. Only one that you took from others waits for your yes, as when you [install it in the app](share.md).

<!-- FILL IN (INK-130): this goes at the first release. -->
**These commands are not on npm yet**, where they come from. For now type them in the folder that you [built Aplat in](start.md#before-the-first-release), without installing: `node cli/create.ts my-dashboard`, `node cli/aplat.ts dev my-dashboard` and `node cli/aplat.ts dashboard publish my-dashboard`.

![The page Create a dashboard on your computer, with the commands to type](pictures/computer.png)

## More than one on a screen

Open **Screens** and press your screen. **What it shows** has its dashboards. Drag them into another order, or use the arrow keys on the dots in front. **Add** has the others that you have, and the cross takes one off.

"Cycle dashboards" is **Manual** at first: they turn when someone presses a button. With **Schedule** they come by themselves:

- **Simple:** the next one every so many minutes, hours or days. With days it changes at midnight. Minutes and hours rest at night, from 23:00 to 6:00.
- **Custom:** a day in blocks, for the days of the week that you choose. Drag where a block begins, or press it to change its dashboard and times.

![The dashboards of the screen Kitchen](pictures/shows.png)

## What the buttons do

The three buttons on top of the screen turn to the dashboard before, to the next one, and clean the screen. You can choose something else for each: open **Screens**, press your screen, and then **Device**.

A button can show one of the dashboards on this screen, start a scene of Home Assistant, or do nothing. Your choice counts at once.

![The settings of a screen, where the left button starts the scene Film](pictures/buttons.png)

While Aplat is offline, the buttons do what they did at first.
