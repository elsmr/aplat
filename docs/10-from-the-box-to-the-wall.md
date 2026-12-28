# From the box to the wall

For someone who bought a reTerminal E1003 yesterday. A plan: most of it is not built. To look at: `.scratch/onboarding/index.html`.
**(r)** read, **(m)** measured, **(c)** reckoned; no mark is a proposal. More links: `.scratch/research/fresh/07-docker-at-home.md`.

Aplat is one Docker image on something at home that is always on. A public page installs screens (decision 14).

## The journey

| | You | The screen | On your computer |
|---|---|---|---|
| 1 | Give Aplat a place | in its box | our page: "What is always on in your home?" |
| 2 | Open Aplat, "Add a screen", **type a name** | | Aplat makes a key and opens our page |
| 3 | Plug in, switch to ON, Install | Seeed's welcome, then Aplat | our page copies the old settings, takes the Wi-Fi out of them, writes for about a minute (c) |
| 4 | Hang it up | **time, date, month** | "It works", said by the screen through the cable |
| 5 | Connect weather, a calendar, Home Assistant | your day | each asks only for what it needs |

**What a person types:** a name, with a room as the example in the field. The name and password of the Wi-Fi only if nobody ever set the screen up: Seeed keeps them readable in `nvs.net80211`, as `sta.ssid` and `sta.pswd` (m: a copy of a real screen), and the installer copies that part anyway (r: `installer/src/install.ts`, `hc/installer`). What step 1 asks on top is below.

**First Aplat, then the screen.** Installing replaces software that already shows more than a clock. Who stops halfway through step 1 has lost nothing. It is also the way with the least to build: the server draws the first page, and the key comes with the link.

**The other way round** works as well, and our page offers it in small letters. The screen gets the Wi-Fi and the time zone of the browser, but no server. It shows time, date and month, and "Next: give Aplat a place at home". Later it finds Aplat, both show the same number, and you say yes and give the name. This needs new firmware: it can draw a clock alone, but no date and no month, and it has its time from the server (r: `server/src/alone/pack.ts`, `hc/alone`).

## A place for Aplat

The page asks what you have, not whether you know Docker.

| You have | You do | Honest |
|---|---|---|
| A computer that never sleeps | Install Docker Desktop, paste one line in the terminal, let it start when you sign in | It starts [only after someone signs in](https://docs.docker.com/desktop/settings-and-maintenance/settings/) (r), so not by itself after a power cut. Linux does |
| A NAS | Synology: [Container Manager, Project, Create](https://kb.synology.com/en-global/DSM/help/ContainerManager/docker_project), paste our text, Done (r). Open its address with the port behind it | [Not every model](https://www.synology.com/en-us/dsm/packages/ContainerManager) (r). QNAP, UGREEN, Unraid and TrueNAS have the same under another name (r) |
| Home Assistant | Press our link, Add, Install, Start | [Only Home Assistant OS](https://www.home-assistant.io/apps/) has apps (r). Nothing to type |
| Nothing | Buy a [Home Assistant Green](https://www.home-assistant.io/green/), €179 (r), socket and router, choose a name and a password there, then as above | You get Home Assistant too. Preparing itself [can take 20 minutes](https://www.home-assistant.io/getting-started/onboarding/) (r). Nobody ran Aplat on one: 4 small cores, 4 GB |

Someone who never heard of Docker takes the last row: it is the only one from nothing without a terminal or a pasted file. A Raspberry Pi 5 kit costs [as much](https://db-tronic.de/products/raspberry-pi-5-kit) and needs a terminal (r). Who wants none of these keeps Seeed's software; we say so.

## What stands against it

- **An https page and http at home.** They never call each other. Aplat opens a link, the page writes by cable, the screen calls Aplat. So no [permission for the home network](https://developer.chrome.com/blog/local-network-access) is needed (r). Aplat cannot install by itself, because Web Serial wants https or localhost (r).
- **The key** is never in an address: our page asks the page of Aplat that opened it (r: `installer/README.md`). It still goes once from Aplat to your browser over http: someone who listens in your Wi-Fi at that moment has it. To repair that, Aplat should hand over a *public* key of its own, and screen and Aplat work out the secret together. The number of "the other way round" needs the same, so build it once.
- **Trust in our page.** It sees the Wi-Fi password and decides what goes on the screen, as any installer does. What we can do: files only, no code from elsewhere, a rule in the page that lets it send nothing, a copy inside the image that works on localhost. None of this helps if someone takes over our host.
- **A container hears no multicast.** Docker Desktop [does not do mDNS](https://github.com/docker/roadmap/issues/238) and a bridge does not pass it on (r, the second only from users). So the screen searches, not Aplat: it tries the known port on all 254 addresses of its network, six at a time, in 35 seconds (m: in memory, with the same network code, not yet on a screen), and stays with the one that proves the key. What it does when is in `protocol/src/search.rs`.
- **The address changes, or was never right.** In a container Aplat does not know its own address in the home, and "localhost" in the browser means nothing to a screen. So the address in the link is a hint and the key decides; the same search repairs a wrong one, as long as the port is right. Aplat still refuses localhost, asks for the right address, and advises a fixed one in the router. A guest network stays out of reach.
  - **When:** the known address first. After 15 seconds without an answer all others, the nearest numbers first, and the known one again every few seconds. Then it rests: a minute, after ten rounds five, on a battery ten minutes and then an hour. Of a larger network it tries the 1016 nearest, 254 in a round, and outside of private networks nothing.
  - **What it finds is only in memory.** The settings are next to the password of the Wi-Fi and the key, and a power cut while they are written would cost a trip with the cable. So after each start it searches again, for a minute at most.
  - **A stranger who answers** gets the id and the firmware of the screen, and a proof that only fits his own question. He cannot make the proof of a server from it. But who stands between both and passes on every word is believed, as anybody in the Wi-Fi who redirects traffic already is. He sees the page and touches, and can draw. He cannot listen, or install firmware.
- **Others do this already.** [Tesserae](https://tesserae.ink/flash/) installs this screen from a public page and sends Wi-Fi and server by cable (r). We win only with what comes after: live changes, touch, pages in your words.

**The worst step is still the driver on a Mac.** macOS has none for this USB chip (r: `fresh/04-device.md`). WebUSB may do without; nobody has tried it on a Mac without the driver (INK-76). Not in Safari, not from an iPhone; [Android only on some](https://groups.google.com/a/chromium.org/g/blink-dev/c/yGhvQ6mEmcY) (r).

## When it goes wrong

The screen says what is true and then the next step; the words are in the storyboard. Before it can speak, our page does: wrong browser, asleep after 30 seconds, a cable that only charges, the driver, 2.4 GHz, WPA3 alone. New with a container: **"Aplat does not know me"**, when it was set up again without its folder. So the text that we give people always puts that folder in a fixed place, and Aplat says that it needs a copy.

## Architecture

| Part | Where | Holds | New versions | When it is gone |
|---|---|---|---|---|
| **Aplat**: app, server, data | one image, one folder | keys of apps and screens, dashboards | from the NAS, Home Assistant or Docker; Aplat says when there is one | screens go on with stored pages and the clock |
| **Firmware** | the screen | Wi-Fi, its key, address, pages | from Aplat by Wi-Fi after a yes; goes back by itself (r: `docs/08`) | |
| **Our page** | internet | nothing of anybody | | all goes on; for new screens there is the copy in the image |

The link names the version of Aplat, and the page takes the firmware that fits it.

**Who may open Aplat?** Today nobody can in a container: `/api`, `/mcp` and all pages answer only 127.0.0.1 (r: `isLocal`, `server/src/server.ts`), and behind Docker every caller has another address. Proposal: the first browser that opens a new Aplat owns it, as with Home Assistant; it holds no keys yet at that moment. Every other browser needs a yes from there, or a number from a connected screen. Inside Home Assistant its own sign-in does this.

## After that

- **Several dashboards on one screen** (INK-90): a list with an order. Two fingers or the white buttons turn them, or they turn by themselves, every so many minutes or by the time of day; a touch stops that for a while. Without Aplat the first page of each still turns, three at most (r: `INK-65`).
- **Sharing** (INK-91): a file or a link with made-up data, never data, names or keys. Three sizes: a **dashboard**, a **template** with a few choices, a **block** for someone else's dashboard. Who gets one first sees what it reads and what it can change.
- **Second screen:** steps 2 and 3. **Moving Aplat:** copy the folder, start it there; the screens search. **Giving away:** "Remove" empties the screen; without Aplat, both white buttons for ten seconds. Seeed's software comes back [by cable](https://sensecraft.seeed.cc/hmi/tools/firmware) (r).
- **TRMNL and Kindle** enter or open an address. Neither was tried for real.

## What to build, in order

| # | What | Size | Needs |
|---|---|---|---|
| 1 | The image for Intel and ARM, one folder (INK-82) | large | being built |
| 2 | Opening Aplat from another computer or a phone (INK-83) | medium | without it 1 is of no use |
| 3 | "Add a screen": name, key, address, link | small | app, installer |
| 4 | Our page: the installer, and the Wi-Fi out of the old settings (INK-44, 76) | medium | an address of ours |
| 5 | The first page: time, date, month (INK-78) | small | - |
| 6 | The screen searches for Aplat by its key (INK-131) | medium | built, not yet tried on a screen |
| 7 | App for Home Assistant; measure it on a Green | medium | 1, 2 |
| 8 | New words on the screen; networks and results by cable (INK-77) | medium | firmware |
| 9 | **A stranger tries it, with a clock** (INK-81) | small | 1 to 8 |
| 10 | Several dashboards; weather and calendar by link (INK-90, 79) | medium | app |
| 11 | Public key in the link, the number, the screen first with its own clock page | large | 6 |
| 12 | Sharing (INK-91); Wi-Fi on the glass (INK-84); a program for Mac and Windows, if at all (INK-80) | - | |

**Only the owner can decide:** the name, address and licence under which this is public; whether "buy a Green" is an answer we want to give; whether the first browser may own Aplat, or has to prove more.
