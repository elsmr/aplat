# When something does not work

Look for what you see. The log often says more: `docker compose logs --tail 50`, on the computer that Aplat runs on, in the folder `aplat`. In Home Assistant it is at the app, under **Log**.

## Opening Aplat

| You see | Do |
|---|---|
| The page does not open | Type `http://`, not `https://`, and `:4180` at the end. Is the number still right? Your router shows it. Is this computer in the same network, and not in the one for guests? |
| It wants a code | Look at your screen: it shows one for a minute. Press "Show the code again" when it is gone. Without a screen it is in the log. It works once, for ten minutes, and you do this once on each device |
| It is new to you, but wants a code already | Another browser was first. The log says which one. Come in with a code, and remove that browser in **Settings**, at **Access** |
| `docker compose ps` does not say `healthy` | Wait a minute. Then look in the log |
| A page that says that your settings are from a newer Aplat | This Aplat is older than the one before it. Nothing was changed. Update it, and all is as it was |
| The clocks are wrong | Write your time zone in `compose.yml`, like `TZ: Europe/Paris`, then `docker compose up -d` |

## Installing the screen

| You see | Do |
|---|---|
| The screen is not in the list of the browser, or does not answer | It can be off or asleep. Slide the switch on its back to ON and press the green button on top. It falls asleep after 30 seconds |
| Still not, and a red light is on | That cable only charges. Take the one from the box |
| Still not, on a Mac | It needs a driver, and your yes in the settings: [how](https://wiki.seeedstudio.com/getting_started_with_reterminal_e1003/) |
| Still not, on Windows | Wait a minute with the cable in. Windows gets the driver by itself |
| "This browser cannot talk to a screen" | Use Chrome, Edge or a new Firefox on a computer. Safari, an iPhone and an iPad cannot do it |
| "Another program is using the screen" | Close other pages and programs that talk to it |
| The connection broke off | Leave the cable in and start again. Nothing is lost |

## The screen says what is wrong

It tries again by itself, so when you have repaired it, only wait a minute.

| The screen says | Do |
|---|---|
| "New here" | It has no settings yet. In Aplat press **Add a screen**, with the screen on the cable |
| "I can't find your Wi-Fi" | Is the router on, and near enough? The screen only hears 2.4 GHz, so switch that on in the router |
| "I can't join this Wi-Fi" | Set the router to WPA2, or to WPA2 and WPA3 together |
| "Wrong Wi-Fi password" | Put the screen on the cable again. Open it in Aplat and press **Install**, or **Add a screen** when that button is not there. The page that opens asks for the password |
| "No Wi-Fi" | It does not know why. Go through the list below |
| "No address from the router" | Switch the screen off and on. Does it stay? Then start the router again |
| "No connection to Aplat" | The Wi-Fi works. Is Aplat running, and at the same number as before? See the address and the firewall below |
| "Aplat doesn't know me" | It was removed from Aplat, or Aplat lost its data. Press **Add a screen**, with the screen on the cable |

## The screen does not connect

| Look at | Do |
|---|---|
| The Wi-Fi | The screen only hears 2.4 GHz, and cannot do WPA3 alone. Set the router to WPA2, or WPA2 and WPA3 |
| The password | Capital letters count |
| The address | The number has to be that of the computer that Aplat runs on. Did your router give it another one? Give it the old one back. Otherwise the screen has to go on the cable again, with the new address |
| A firewall on that computer | Let port 4180 through |

## The screen shows the wrong thing

| You see | Do |
|---|---|
| Traces of an older picture | Press the green button on top. Aplat cleans it each night at 3:00 too. You can choose another time: **Screens**, your screen, **Device**, "Clean the display" |
| Small signs at the top right, and an old time | The Wi-Fi or Aplat is offline. The screen goes on by itself when they are back |
| A part of a dashboard is empty | It misses an app. Its page in Aplat says which one, and **Configure** has **Connect** next to it |
| Data that is old | Look at **Data**: an app that does not answer is marked there, with the reason |
| "The new version does not work" | The screen shows the version before. Open the dashboard: it says what is wrong. Give that to your agent, or go back to an older one |
| A button does nothing | **Screens**, your screen, then **Device**. It says so there when a dashboard or scene of a button is gone |
| It hangs upside down | **Screens**, your screen, **Device**, and the button with the round arrow |

## I want the software of Seeed back

You can do that at any time, over the cable, on [their page](https://sensecraft.seeed.cc/hmi/tools/firmware), in Chrome or Edge on a computer. Plug the screen in, as when you put Aplat on it. Choose the reTerminal E1003 there, and "Full Flash". Is the screen not in the list, or does nothing happen? Then switch it on and press the green button.

Take the screen out of Aplat too: **Screens**, your screen, **Device**, "Remove this screen". Its dashboards stay.

## Still stuck?

In Aplat, open **Settings** and **Report a problem**. Write what went wrong and press **Open on GitHub**: the issue is filled in, and you send it there. The log only goes along when you tick it, and it can have names of things in your home. Does Aplat not start? Then write an [issue](https://github.com/elsmr/aplat/issues) yourself. Never put a backup of your Aplat there, because it has your keys in it.

Did you find something that is not safe? Then read [SECURITY.md](../../SECURITY.md) first.
