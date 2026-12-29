# Backup and updates

Both are in **Settings**.

![Backup and restore in the settings](pictures/copies.png)

## Download a backup

Do this now that all works, and before each update.

1. Open **Settings**, and there **Backup and restore**.
2. Press **Download a backup**.

**You see** that your browser downloads one file that ends in `.copy`. It has your screens, your dashboards with all their versions, and what you connected.

**Your keys and passwords are in it.** Whoever has this file can open your home. Keep it where only you can get it, and not only on the computer that Aplat runs on.

## Restore a backup

1. Open **Settings**, and there **Backup and restore**.
2. Under "Restore", choose the file and press **Restore**. Aplat asks if you are sure, because the backup takes the place of all that is there now.

**You see** "Aplat starts again with the backup", and a moment later your screens. What was there before is not gone: it is in a folder beside the settings, called `before-copy`.

## Move to another computer

1. Download a backup from the old Aplat.
2. Stop the old one: `docker compose down`, in its folder. A screen listens to only one Aplat, so there must never be two with the same backup.
3. [Start Aplat](start.md#1-give-aplat-a-place) on the new computer, open it in your browser and press **Start**.
4. Open **Settings**, and there **Backup and restore**. Choose the file and press **Restore**.
5. Give the new computer the same number as the old one had, in your router. A screen looks for Aplat at that number.

   <!-- FILL IN (INK-131): the screen finds Aplat again by itself. -->
   Can it not have the same number? Then the screen has to go on the cable once more, see [Put Aplat on the screen](start.md#3-put-aplat-on-the-screen).

**You see** your screens come back within a minute. The browsers and agents that had access still have it, when they open the same address.

An app that runs on the computer of Aplat itself, with `localhost` or `127.0.0.1` as its address, you have to connect again.

## Update Aplat

Aplat never updates itself. When there is a new version, it says so on **Screens** and in **Settings**, at **About**, with the command to copy. It asks GitHub for that at most once a day, while you have it open, and you can switch that off.

<!-- FILL IN (INK-130): with the public image: download a backup, `docker compose pull && docker compose up -d` in the folder with compose.yml. The commands below go. -->
**There is no released version yet**, so for now it does not tell you. You get the newest and build it again, in the folder `aplat` on the computer that Aplat runs on. Download a backup first.

```sh
git pull
pnpm install
(cd app && pnpm build)
(cd installer && pnpm build)
docker compose up -d --build
```

**You see** your screens come back within a minute. Meanwhile they keep their picture.

Going back to an older Aplat does not always work: when a newer one wrote your settings in a new way, the older one leaves them alone and shows only one page that says so. Update it again, and all is as it was.

Do you want to stay with the older one? Give it an empty place: in `compose.yml`, write another name for `data`, in both places, and start it. Then open it, press **Start**, and restore a backup from **before** the update. One from after it is refused. Your data from before stays where it was.

## Update a screen

When there is new software for a screen, "Update" stands beside its name in Aplat. Open **Device** there and press **Update**. It comes over Wi-Fi, one screen at a time, and the dashboard goes on meanwhile. If the new software does not work, the old one comes back by itself.

## Take Aplat away

`docker compose down` stops it and keeps your data. `docker compose down --volumes` **deletes all your data too**, and only a backup brings that back.

To give a screen away, [put the software of Seeed back](help.md#i-want-the-software-of-seeed-back) first. Your Wi-Fi password is on it, and we did not check if that takes it away.
