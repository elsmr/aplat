# Connect your data

Dashboards show made-up data until you connect the app that they need. You do that in **Data**, at the top of Aplat, or right on the page of a dashboard that needs it.

Aplat keeps the keys on your own computer and never shows them again. A dashboard never sees a key: it only gets the answers.

**A key decides what your screens can do.** Whoever stands in front of a screen can press what is on it. So where an app lets you choose, give a key that can do no more than that.

## Home Assistant

For lamps, heating, sensors, music, energy and more.

1. In Home Assistant, click your name at the bottom left, then **Security**. At the bottom, under "Long-lived access tokens", press **Create token** and copy it. You see it only once.

   A token can do all that its user can. To give your screens less, make a user of their own in Home Assistant first, one that is not an administrator, sign in as that user and make the token there.
2. In Aplat, open **Data**, find Home Assistant and press **Connect**.
3. Type where it is, as in your browser, like `192.168.1.20:8123`. Use the number and not a name that ends in `.local`.
4. Paste the token and press **Connect**.

![Data with Home Assistant open: a field for where it is, and one for the token](pictures/home-assistant.png)

**You see** Home Assistant under "Connected".

Now try the example **Home**. It finds your rooms, lamps, heating, music and calendars by itself. What it cannot know, like which scene is for watching TV, you choose under "It can show more".

![The example Home, with made-up data](pictures/home.png)

## Calendars

For Google, Apple, Outlook, Nextcloud and any other that gives a secret address (iCal). Aplat only reads them. Someone who has that address can read the calendar too, so keep it to yourself.

1. In Aplat, open **Data**, find Calendar and press **Connect**.
2. Type whose calendar it is, like Noor.
3. Press "Where it is in Google", or in Apple or Outlook, and follow the steps there.
4. Paste the address and press **Connect**.

![Data with Calendar open: a field for whose it is and one for its secret address, and where to find that](pictures/calendar.png)

**You see** Calendar under "Connected". For the next person press "Add a calendar" there.

Aplat looks every ten minutes. Google, Apple and Outlook themselves can take hours to put a change into that address.

Do you have Home Assistant with calendars in it? The example Home takes those. The examples Today, Out the door and Our week take the ones that you add here.

## Other apps

Type a name in the field at the top of **Data**. Aplat knows, among others, Norish, Todoist, Immich, GitHub, Linear, n8n, Jellyfin, Mealie, Grocy, Paperless-ngx, Miniflux, Grafana and Notion, and says for each where you find its key. Weather comes from Open-Meteo and needs no key.

We tried Home Assistant and Norish for real. The others are made from what their makers write about them.

**Some apps want you to sign in**, like Notion. The app then opens in a new tab and asks if Aplat may use it. After you allow it, that tab shows a page that does not open. That is how it should be. Copy its whole address, from the bar at the top, and paste it in Aplat.

**Is your app not in the list?** Paste its address in the same field, when it has an API or an MCP server. Aplat looks what it is and asks for a key when it needs one. A dashboard for it is something for [your own agent](dashboards.md#say-what-you-want).

## Disconnect

Press **Disconnect** behind the app. Aplat deletes its key. Dashboards that use it show made-up data again.
