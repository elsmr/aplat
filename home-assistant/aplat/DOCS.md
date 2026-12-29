# Aplat

## Start

1. Press **Start**, and switch on **Show in sidebar**.
2. Open **Aplat** in the sidebar. Your Home Assistant is connected already.
3. Press **Add a screen** and follow the steps.

Each admin of your Home Assistant can open Aplat there. Others in your home do not see it.

## Good to know

- **Your screens look for Aplat at the number of this computer**, with port 4180, like `192.168.1.10:4180`. Tell your router to keep that number the same. When you change the port, each screen needs the new address.
- **You can also open that address in a browser.** It asks for a code there. The code is on your screens for a minute, and here under **Log**.
- **Aplat can do in your home what an admin can.** A dashboard that someone else made can only use what you said yes to, and never a lock or an alarm.
- **Switch on Watchdog**, and Home Assistant starts Aplat again when it stops.
- **Backups of Home Assistant have Aplat in them**, with the keys of the apps that you connected. So encrypt them.
- **Disconnected your Home Assistant in Aplat?** Open **Data**, press **Connect** at the top, and then **Connect** at Home Assistant.

Something does not work? The [guide](https://github.com/elsmr/aplat/blob/main/docs/guide/help.md) helps.
