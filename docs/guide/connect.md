# Connect your data

A dashboard gets its data from your apps, and stays empty where one is not connected. You do that in **Data**, at the top of Aplat, or right at **Configure** of a dashboard that needs it.

Aplat keeps the keys on your own computer and never shows them again. A dashboard never sees a key: it only gets the answers.

**A key decides what your screens can do.** Whoever stands in front of a screen can press what is on it. So where an app lets you choose, give a key that can do no more than that.

## Home Assistant

For lamps, heating, sensors, music, energy and more.

Does Aplat run as an app in Home Assistant? Then it is connected already, and you make no token. It can do what an admin can.

1. **Choose who your screens are.** They get a token, a long key, and it can do all that its user in Home Assistant can. To give them less than you have, make a user for them first, one that is not an administrator, and sign in as that user for the next step. Or go on as yourself.
2. In Home Assistant, click the name at the bottom left, then **Security**. At the bottom, under "Long-lived access tokens", press **Create token** and copy it. You see it only once.
3. In Aplat, open **Data** and press **Connect** at the top. Then press **Connect** at Home Assistant.
4. Type where it is, like `192.168.1.20:8123`. Do you open it as `homeassistant.local`? Aplat may not find that name, so use its number. Your router shows it in its list of devices.
5. Paste the token and press **Connect**.

![Connect an app, with Home Assistant open: a field for where it is, and one for the token](pictures/home-assistant.png)

**You see** Home Assistant in **Data**, with "Connected".

Now open **Dashboards** and **Home**. It has your own rooms, lamps, heating, music and calendars, by itself.

What it cannot know, like which scene is for watching TV, you choose at **Configure**. It also asks to show the messages of its screen. Those are for later, when Home Assistant [sends some](../../server/README.md#messages), like "Someone is at the door". You can leave it: the rest works without.

## Calendars

For Google, Apple, Outlook, Nextcloud and any other that gives a secret address (iCal). Aplat only reads them. Someone who has that address can read the calendar too, so keep it to yourself.

1. In Aplat, open **Data** and press **Connect** at the top. Then press **Connect** at Calendar.
2. Type whose calendar it is, like Noor.
3. Press "Where it is in Google", or in Apple or Outlook, and follow the steps there.
4. Paste the address and press **Connect**.

![Connect an app, with Calendar open: a field for whose it is and one for its secret address, and where to find that](pictures/calendar.png)

**You see** Calendar in **Data**, with "Connected". For the next person press the three dots there, and "Add a calendar".

Aplat looks every ten minutes. Google, Apple and Outlook themselves can take hours to put a change into that address.

Do you have Home Assistant with calendars in it? Home takes those. Today, Out the door and Our week take the ones that you add here.

## Other apps

In **Data**, press **Connect** and type a name in the field at the top. Aplat knows, among others, Norish (recipes and groceries), Todoist, Immich, GitHub, Linear, n8n, Jellyfin, Mealie, Grocy, Paperless-ngx, Miniflux, Grafana and Notion, and says for each where you find its key. For the weather press **Connect** at Open-Meteo. It needs no key.

We tried Home Assistant and Norish for real. The others are made from what their makers write about them.

**Some apps want you to sign in**, like Notion. The app then opens in a new tab and asks if Aplat may use it. After you allow it, that tab shows a page that does not open. That is how it should be. Copy its whole address, from the bar at the top, and paste it in Aplat.

**Is your app not in the list?** Paste its address in the same field, when it has an API or an MCP server: a door for other programs. The app's own help says if it has one. Aplat looks what it is and asks for a key when it needs one. A dashboard for it is something for [your own agent](dashboards.md#make-your-own).

## More than one home

You can connect the same app twice, like the Home Assistant at home and that in a cabin: press **Connect another** and give it a name. At **Configure** of a dashboard you choose which one it takes. You can also choose **Do not use**: then it gets nothing from that app, and goes on without it.

## When something is wrong

An app that does not answer has "Offline" beside it in **Data**, with the reason. When its address or key is another one now, press **Reconnect** and fill them in.

To end it, press the three dots and **Disconnect**. Aplat first says which dashboards use it, and then deletes its key. They get nothing from it then.
