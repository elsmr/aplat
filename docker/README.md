# Aplat in a container

For a computer that is always on: a NAS, a small PC, a Raspberry Pi with 64 bits. It needs Docker with Compose, 400 MB of disk, and 300 MB of memory for one screen or 550 MB for five.

Tried on ARM, in Docker on a Mac. Each release starts the image on an Intel computer at GitHub too, but nobody has it at home on one yet. No NAS and no Raspberry Pi was tried either.

## Start

It needs only `compose.yml`:

```sh
curl -fLo aplat/compose.yml --create-dirs https://raw.githubusercontent.com/elsmr/aplat/main/compose.yml
cd aplat
```

Write your time zone at `TZ` in it, like `Europe/Paris`, or clocks are wrong. Then start it:

```sh
docker compose up -d
```

To build the image yourself, in a copy of the repository, you need [Node](https://nodejs.org) 26 and [pnpm](https://pnpm.io/installation):

```sh
pnpm install
pnpm --dir app build
pnpm --dir installer build
docker build -t ghcr.io/elsmr/aplat .
docker compose up -d
```

Compose takes the image that is there. `docker compose pull` puts the released one in its place.

Open `http://<that computer>:4180`. The first browser gets it with one click, so do that right away, and before you let anybody from outside reach that port. When you find that somebody was faster, `docker compose logs` says which browser it was, and you take it out at "Access", in Settings, after you came in with a code. Every later one needs a code: it is on your screens for a minute, and in `docker compose logs`. A screen gets the same address and port as its server. Use a number that does not change, like `192.168.0.5:4180`, not a name that ends in `.local`.

## What is where

All that is yours is in the volume `data`: settings, keys, dashboards with their versions, and who may come in. The rest of the container can be thrown away.

| | |
|---|---|
| Another address | A container does not see its own address in your home. Aplat finds it out from your browser and your screens, and asks when it cannot. To say it once for all, set `APLAT_ADDRESS: 192.168.0.5:4180` under `environment` in `compose.yml` |
| Update | Download a backup, then `docker compose pull && docker compose up -d`. The volume stays |
| Copy | In Aplat, Settings, "Backup and restore". One file, and **it has your keys in it** |
| Put a copy back | On the same page, also in a new Aplat: press Start there first. Stop the old Aplat before that |
| Back to an older Aplat | Write its number in the file `.env` next to `compose.yml`, like `APLAT_VERSION=1.3.0`, then `docker compose up -d`. Often that is all. When a newer one wrote your settings in a new way, it says "These settings are from a newer Aplat" and changes nothing. Give it an empty volume: in `compose.yml` write another name for `data`, in both places. Then open it, press Start, and put back a copy that you saved before the update. The volume from before stays |
| Without the app | `docker compose exec -T aplat tar -C /data -cf - . > aplat.tar`, and back with `docker compose stop`, `docker compose run --rm -T --entrypoint tar aplat -C /data -xf - < aplat.tar` and `docker compose start` |
| Is it well? | `docker compose ps` says `healthy`. Docker starts it again after a crash, but not when it is only `unhealthy` |
| Speaking instead of typing | `docker compose exec -e ELECTRON_RUN_AS_NODE=1 aplat server/node_modules/electron/dist/electron server/src/voice/files.ts /data/screens.json`, once: 402 MB in the volume. While someone speaks it takes up to 1.5 GB of memory more, and that is free again 5 minutes later. Tried in a container with a recording |
| Another port | change only the first number in `ports` |
| A folder of your own | write `./data:/data` in the place of `data:/data`, and give that folder to user 1000 first: `mkdir data && sudo chown 1000 data` |

## From the Mac to the container

Download a backup from the Aplat on the Mac, in its settings, and stop it, so that a screen never has two. Then start the container, open it, and restore the backup there. An app whose address has `127.0.0.1` or `localhost` in it has to be connected again: in the container that means the container itself.

The screen keeps the address of the Mac until you write a new one to it with the [installer](../installer/README.md).

## The sandbox

Agents write the pages, so Chromium locks each one up. It needs three things that Docker forbids: `clone` and `unshare` for a new user namespace, and `chroot`. Docker takes another list only from a second file, so `compose.yml` switches its list off with `seccomp=unconfined`. Each page still has the list of Chromium. Aplat itself has none, so a page that breaks out of its sandbox can ask more of the kernel. The container has no other rights, cannot get more, does not run as root and cannot write to its own disk.

- `The SUID sandbox helper binary was found, but is not configured correctly`: the computer does not allow user namespaces, or `seccomp=unconfined` is missing. **Do not add `--no-sandbox`:** then a bad page gets much closer to your keys.

## What is in it

`Dockerfile` ends with an empty image and only puts in what Aplat uses. `docker/collect` finds the libraries of Electron, and stops the build when a font is lost. So there is no package manager, no `ls` and no `curl` in it, but `bash`, `git` and `tar`. **A program that Aplat starts has to be named in `docker/collect`**, also when another program starts it.

| | Download | Disk |
|---|---|---|
| ARM | 165 MB | 384 MB |
| Intel | 168 MB | 390 MB |

Of that, Electron is 262 MB on disk. Before a new version, `docker/measure <image> 1` and `docker/measure <image> 5` say what it takes with 1 and 5 screens, and `docker/try <image> <image before>` does what people do with it: update, and go back with a copy. On 29 December 2026, on a busy Mac:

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

`ghcr.io/elsmr/aplat-home-assistant` is the image of the app for Home Assistant OS, and `docker build --target home-assistant --build-arg VERSION=0.1.0` makes it here: the same Aplat, that begins as root. `../home-assistant/aplat` says what Home Assistant shows of it, and `../repository.yaml` makes this repository one that people can add there. The version in `config.yaml` is the tag of the image.

- `docker/start` gives `/data` to our user, because Home Assistant makes it as root. Then it becomes that user, without any rights and without a way back.
- `server/src/supervisor.ts` connects the home by itself, with the token that comes with each start. `docker/start` takes it out of the environment, and it is in no copy. Who signed in there as an admin is in without a code. That counts only from `172.30.32.2`, the number of the Supervisor. Another app in that network could take this number with a trick, because Home Assistant does not forbid it, and then come in here as in every app with ingress. Port 4180 has its door as always, but nobody gets a new Aplat there with one click.
- After a backup is put back, Aplat asks Home Assistant to start it again.
- Home Assistant switches Docker's list off for all its apps. The sandbox of Chromium works all the same: tried on 29 December 2026 on Home Assistant OS 18.4 for ARM, emulated. Without a sandbox Aplat does not start.

The Supervisor there installs, starts and restarts the app, and calls it healthy. It keeps out who is no admin. Core was not in that trial, so nobody has signed in through a real Home Assistant yet. A real device, Intel and the way through Nabu Casa were not tried either.
