# Update and copy

These commands go in the terminal of the computer that Aplat runs on, in the folder `aplat`.

## Make a copy

Do this before each update, and once when all works.

```sh
docker compose exec -T aplat tar -C /data -cf - . > aplat-copy.tar
```

**You see** the file `aplat-copy.tar`. It has your settings, your screens and all versions of your dashboards. **It also has the keys of your apps**, so keep it where nobody else comes.

## Put a copy back

```sh
docker compose stop
docker compose run --rm -T --entrypoint tar aplat -C /data -xf - < aplat-copy.tar
docker compose start
```

**You see** your screens and dashboards again.

## Move to another computer

1. On the old one: make a copy, as above. Then `docker compose down`, so that a screen never has two.
2. Bring the file `aplat-copy.tar` to the new one.
3. On the new one: [start Aplat](start.md#1-give-aplat-a-place), but do not open it yet. Put the file in its folder `aplat`, and put it back as above.
4. Give the new computer the same number as the old one, in your router. A screen looks for Aplat at that number. <!-- FILL IN (INK-131): the screen finds Aplat again by itself. -->With another number the screen has to go on the cable once more, see [Put Aplat on the screen](start.md#3-put-aplat-on-the-screen).

## Update Aplat

<!-- FILL IN (INK-132, INK-130): the app says when there is a new version; with the public image this is `docker compose pull` and `docker compose up -d`. And a copy from the app. -->
There is no released version yet. For now you get the newest and build it again:

```sh
git pull
pnpm install
(cd app && bun run build)
(cd installer && bun run build)
docker compose up -d --build
```

**You see** your screens come back within a minute. Meanwhile they keep their picture.

## Update a screen

When there is new software for a screen, its page in Aplat has the button **Install the new version**. It comes over Wi-Fi, one screen at a time, and the dashboard goes on meanwhile. If the new software does not work, the old one comes back by itself.

## Take Aplat away

`docker compose down` stops it and keeps your data. `docker compose down --volumes` **deletes all your data too**, and nothing brings that back but a copy.

To give a screen away, [put the software of Seeed back](help.md#i-want-the-software-of-seeed-back) first. Your Wi-Fi password is on it, and we did not check if that takes it away.
