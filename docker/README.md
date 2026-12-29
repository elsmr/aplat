# Aplat in a container

For a computer that is always on: a NAS, a small PC, a Raspberry Pi with 64 bits. It needs Docker with Compose, 400 MB of disk, and 300 MB of memory for one screen or 550 MB for five.

Tried on ARM, in Docker on a Mac. The image for Intel builds, but nobody has started it on an Intel computer. No NAS and no Raspberry Pi was tried either.

## Start

There is no published image yet, so you build it from this folder's parent. That needs [Node](https://nodejs.org) 26 and [pnpm](https://pnpm.io/installation):

```sh
pnpm install
(cd app && pnpm build)
(cd installer && pnpm build)
docker compose up -d --build
```

First write your time zone in a file `.env` next to `compose.yml`, like `TZ=Europe/Paris`, or clocks are wrong.

Open `http://<that computer>:4180`. The first browser gets it with one click, so do that right away, and before you let anybody from outside reach that port. When you find that somebody was faster, `docker compose logs` says which browser it was, and you take it out at "Who has access" after you came in with a code. Every later one needs a code: it is on your screens for a minute, and in `docker compose logs`. A screen gets the same address and port as its server. Use a number that does not change, like `192.168.0.5:4180`, not a name that ends in `.local`.

## What is where

All that is yours is in the volume `data`: settings, keys, dashboards with their versions, and who may come in. The rest of the container can be thrown away.

| | |
|---|---|
| Another address | A container does not see its own address in your home. Aplat finds it out from your browser and your screens, and asks when it cannot. To say it once for all, set `APLAT_ADDRESS: 192.168.0.5:4180` under `environment` in `compose.yml` |
| Update | `git pull`, then all that is under Start again. The volume stays |
| Copy | In Aplat, "Copies and updates" at the end of every page. One file, and **it has your keys in it** |
| Put a copy back | On the same page, also in a new Aplat: press Start there first. Stop the old Aplat before that |
| Back to an older Aplat | It says "These settings are from a newer Aplat" and changes nothing. Give it an empty volume: in `compose.yml` write another name for `data`, in both places. Then open it, press Start, and put back a copy that you saved before the update. The volume from before stays |
| Without the app | `docker compose exec -T aplat tar -C /data -cf - . > aplat.tar`, and back with `docker compose stop`, `docker compose run --rm -T --entrypoint tar aplat -C /data -xf - < aplat.tar` and `docker compose start` |
| Is it well? | `docker compose ps` says `healthy`. Docker starts it again after a crash, but not when it is only `unhealthy` |
| Speaking instead of typing | `docker compose exec -e ELECTRON_RUN_AS_NODE=1 aplat server/node_modules/electron/dist/electron server/src/voice/files.ts /data/screens.json`, once: 402 MB in the volume. While someone speaks it takes up to 1.5 GB of memory more, and that is free again 5 minutes later. Tried in a container with a recording |
| Another port | change only the first number in `ports` |
| A folder of your own | write `./data:/data` in the place of `data:/data`, and give that folder to user 1000 first: `mkdir data && sudo chown 1000 data` |

## From the Mac to the container

Save a copy in the Aplat on the Mac, under "Copies and updates", and stop it, so that a screen never has two. Then start the container, open it, and put the copy back there. An app whose address has `127.0.0.1` or `localhost` in it has to be connected again: in the container that means the container itself.

The screen keeps the address of the Mac until you write a new one to it with the [installer](../installer/README.md).

## The sandbox

Agents write the pages, so Chromium locks each one up. It needs three things that Docker forbids: `clone` and `unshare` for a new user namespace, and `chroot`. `seccomp.json` is Docker's own list with those three. The container has no other rights, cannot get more, does not run as root and cannot write to its own disk.

- `failed to load seccomp profile`: `docker/seccomp.json` is not next to `compose.yml`. Some web pages for Docker cannot load such a file. There, `seccomp=unconfined` also keeps the sandbox of Chromium on, but takes away Docker's list around it.
- `The SUID sandbox helper binary was found, but is not configured correctly`: the computer does not allow user namespaces, or the list above is missing. **Do not add `--no-sandbox`:** then a bad page gets much closer to your keys.

## What is in it

`Dockerfile` ends with an empty image and only puts in what Aplat uses. `docker/collect` finds the libraries of Electron, and stops the build when a font is lost. So there is no package manager, no `ls` and no `curl` in it, but `bash`, `git` and `tar`. **A program that Aplat starts has to be named in `docker/collect`**, also when another program starts it.

| | Download | Disk |
|---|---|---|
| ARM | 165 MB | 384 MB |
| Intel | 168 MB | 390 MB |

Of that, Electron is 262 MB on disk. Before a new version, `docker/measure <image> 1` and `docker/measure <image> 5` say what it takes with 1 and 5 screens. On 29 December 2026, on a busy Mac:

| | 1 screen | 5 screens |
|---|---|---|
| Memory at rest | 280 MB | 524 MB |
| Memory after 40 taps | 285 to 293 MB | 530 MB |
| Processor at rest | 0.2 to 0.4 % of a core | 0.6 % |
| From a tap to the first changed part, middle | 6 to 7 ms | 8 ms |

The firmware for screens is in it when the build finds it, see [docs/08](../docs/08-safe-updates.md).

## Finding each other

A screen calls the server, so the published port is enough. The server does not call screens and does not announce itself.

Apps that want you to sign in work from any computer. Aplat says what to do when the page after it does not open.

## Home Assistant

Not built. An app there is the same image and also needs:

- a `config.yaml` with `arch: [aarch64, amd64]`, `ports: {4180/tcp: 4180}`, `init: false` and a `watchdog` address. Its `/data` stays by itself, but belongs to root, so the image has to give it to our user at the start.
- for its sign-in (`ingress`): our pages under a longer address than `/`, and trust in who Home Assistant says is there.
- Home Assistant switches Docker's list off for all its apps, so the sandbox should work without `seccomp.json`. Nobody tried.
