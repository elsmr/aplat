# Start

From the box to the first dashboard.

<!-- FILL IN (INK-130): this goes at the first release. -->
**Read this first: Aplat is not released yet.** You can build it yourself and look at everything in your browser. Only who builds firmware too gets it on the screen. [Before the first release](#before-the-first-release) says what is missing.

You need:

- a **reTerminal E1003** and its USB cable
- **a computer that is always on**, with [Docker](https://docs.docker.com/get-started/get-docker/). Aplat lives there. It needs 1 GB of disk and 400 MB of memory
- **the computer in front of you**, with Chrome, Edge or a new Firefox. It can be any, and it does not have to stay on

Both computers and the screen are in the same home network.

## 1. Give Aplat a place

### With Home Assistant

<!-- FILL IN (INK-135, after the image and this repository are public). The button: https://my.home-assistant.io/redirect/supervisor_app/?app=230fa21a_aplat&repository_url=https%3A%2F%2Fgithub.com%2Felsmr%2Faplat, then Install, Start, Show in sidebar, Open. Then go on at 3. -->
**Not there yet.** Later you add Aplat to Home Assistant OS like any other app, without a terminal. For now, take the way with Docker. It works with your Home Assistant all the same.

### With Docker

Which computer is always on in your home?

| You have | Good to know |
|---|---|
| A NAS | It has to run Docker. On Synology that is Container Manager, on others it has another name. Not each model can do it |
| A small computer or a Raspberry Pi | With 64 bits. Linux starts Docker by itself after a power cut |
| A Mac or a Windows computer | Only when it never sleeps. Docker Desktop starts only after someone signs in |

We tried Aplat in Docker on a Mac with an Apple chip, with Colima. Docker Desktop, a NAS, a Raspberry Pi and an Intel computer were not tried yet.

Open a terminal on that computer. On a NAS or a small computer without a monitor you do that from your own: switch on SSH in its settings, then type `ssh your-name@192.168.1.10` in the terminal of your own computer, with its number.

<!-- FILL IN (INK-130): with the public image this is: save compose.yml, write your time zone in it, `docker compose up -d`. Then "Before the first release" goes. -->
**There is no ready image yet.** Do what stands under [Before the first release](#before-the-first-release), and come back.

**You see** `Started` at the end. After half a minute `docker compose ps`, typed in the same folder, says `healthy`.

## 2. Open it

Go to the computer in front of you.

1. **Find the number of the computer that Aplat runs on.** Your router shows it in its list of devices. It looks like `192.168.1.10`. Tell the router to keep it the same, if it can: your screens look for Aplat at this number.
2. **Open `http://192.168.1.10:4180` in your browser**, with your own number. Type `http://` too.
3. **Press Start.**

![A page that says: This Aplat is new. It is yours when you start it here. Below it is a button, Start](pictures/new.png)

**Do this right away.** The first browser that opens a new Aplat gets it, and every later one needs a code. So never let anybody reach it from the internet before that.

**You see** "No screens yet".

![The first page of Aplat: a sleeping cat, No screens yet, and the button Add a screen](pictures/first-screen.png)

## 3. Put Aplat on the screen

Aplat takes the place of the software that is on the screen now. You can [put that back](help.md#i-want-the-software-of-seeed-back) later.

1. **Press "Add a screen".** The reTerminal E1003 is chosen already. Give it a name, like the room where it goes.

   ![A list of screens, with the reTerminal E1003 on top, a field for its name and the button Connect](pictures/which-screen.png)

2. **Plug it in.** Connect the screen to the computer in front of you with the USB cable.
3. **Press "Connect"** and follow the page that opens. It asks you to choose the screen in a small list of your browser. Firefox also asks whether the page may do that. The next time in the same browser it finds the screen by itself. The Wi-Fi comes from the software that was on the screen. If there is none, you type it. The Wi-Fi has to be 2.4 GHz with WPA2: the screen hears nothing else.

   Did no page open? Then Aplat shows the page of your new screen, which says why. Press **Install** there.

   Is the screen not in the list, or does it not answer? Then slide the switch on its back to ON, press the green button on top, and try again. [More that can be wrong](help.md#installing-the-screen).

   ![The page of the new screen: plug it in, install Aplat on it, it shows Home](pictures/connect-screen.png)

   Is "Address of this Aplat" open below the button? Then Aplat is not sure where the screen can find it. It has to be the number that you found in step 2, with `:4180` behind it, like `192.168.1.10:4180`. Never `localhost`: at that address a screen only finds itself.

   <!-- FILL IN (INK-44, hc/setup-page): it opens https://aplat.elsmr.dev/install/. Its pictures: 05-networks, 10-it-works. -->
   **The installer has no address of its own yet**, see [Before the first release](#before-the-first-release).

**You see** Home on the screen: the time, the date and a cat. In Aplat, "Connected" stands beside its name. You can take the cable out of the computer.

Give the screen power where it hangs.

## 4. Make it yours

**Home** shows more as soon as it knows more: your rooms, lamps, heating and music from Home Assistant, and dinner from Norish. [Connect your data](connect.md), and it fills itself.

Do you want something else on the screen?

1. Open **Dashboards** and press **Install**. **Time**, **Month** and **Photo** work at once. The others need your data first.
2. Press **Install** at Month. You see it as it will be on your screen, and you can press on it.
3. Point at "Not on a screen", or press it, and choose **Show on Kitchen**, with the name that you gave.

![The dashboard Month, large, and below it what screens it is on](pictures/dashboard.png)

**You see** the month on the screen a few seconds later.

**Screens** at the top always has your screen, as it is at this moment. Press it to see its dashboards and its settings.

![The page Screens, with Kitchen](pictures/kitchen.png)

## On the screen itself

- **Touch** a button to press it.
- **The right button** on top goes to the next dashboard, and **the left button** to the one before, when the screen has [more than one](dashboards.md#more-than-one-on-a-screen). Two fingers to the side do the same. Dots at the bottom show where you are.
- **The green button** cleans the screen when you see traces of an older picture. It also closes a message.
- Each of the three can [do something else](dashboards.md#what-the-buttons-do), like start a scene.
- **Three fingers up** go back to the first dashboard.
- When Aplat is offline, the screen goes on with what it had. Small signs at the top right say so.

## Others in your home

Someone else opens the same address on their own phone or computer. Your screens then show a code for a minute, and they type it there. After that their browser can do all that yours can.

**Access**, in **Settings**, shows all browsers and agents that can open your Aplat. Yours says "This browser". Remove anyone you do not know.

**Do not make Aplat reachable from the internet.** From outside, use the VPN of your router.

## Next

- [Connect your calendar or Home Assistant](connect.md)
- [Change a dashboard, or make your own](dashboards.md)
- [Download a backup](update.md), now that it works

## Before the first release

This part goes away when Aplat is released. Until then three things are missing.

**1. The image.** You build it, on the computer that Aplat will run on. That needs [Git](https://git-scm.com/downloads), [Node](https://nodejs.org) 26 and [pnpm](https://pnpm.io/installation). We do not know of a NAS on which all three run, so take a computer for it.

```sh
git clone https://github.com/elsmr/aplat.git
cd aplat
```

That makes a folder `aplat` and goes into it. Everything below you type there.

Open the file `compose.yml` in that folder and write your own time zone behind `TZ:`, in the place of `Etc/UTC`. Otherwise the clocks are wrong. [This list](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones) has them all, in the column "TZ identifier".

```
TZ: Europe/Paris
```

Then build and start it. The first time takes some minutes:

```sh
pnpm install
pnpm --dir app build
pnpm --dir installer build
docker compose up -d --build
```

**2. The software for the screen.** We do not give it out yet. Who builds firmware can [make it](../../installer/README.md#trying-it). For all others the guide stops here at step 3. Without a screen you can still open Aplat, connect your data and look at dashboards.

**3. The address of the installer.** For now it only opens in a browser on the computer that Aplat runs on, at `http://localhost:4180`, with the screen on that computer.
