# Security

## Report a problem

Please not in a public issue. Use [Report a vulnerability](https://github.com/elsmr/aplat/security/advisories/new) on GitHub, or write to elias@meire.dev. Say what someone could do with it and how you saw it. One person makes this in his own time, so an answer can take some days. Only the newest version gets repairs.

## What Aplat keeps

All of it is on your own computer, next to `screens.json` (in Docker in the volume `data`). There is no account, and nothing that counts what you do.

A released version asks GitHub at most once a day, while someone has Aplat open, if there is a newer one. That says nothing about your home, but GitHub sees your internet address. You can switch it off in Settings, at About.

| | |
|---|---|
| Keys of your screens, keys or sign-ins of your apps, and their addresses | as plain text in files that only the user of the server can read. Whoever has that folder, or a copy that you saved, has your keys |
| What was there before an update, or before you put back a copy | in a folder beside it, with your keys in it. You can delete it |
| Browsers and agents that may come in | only a hash of their key |
| Your dashboards, with all their versions | |
| A picture of the newest version of each, for the lists | with what it showed of your home then, in files that only the user of the server can read. Not in a backup |
| What answers of your apps look like, to make up data | names of fields, lengths, rounded numbers and words like `open`. Not what was in them |
| When a screen was away, its battery and its Wi-Fi | 30 days |
| What someone says to a screen | not kept. It becomes text on the server |
| Your Wi-Fi password | on the screen only, as plain text in its flash |

## Who can come in

- The computer of the server itself, a browser with a code that is on your screens for a minute, and an agent with its own key, which opens nothing but `/mcp`.
- A computer on which someone typed `aplat login`, after a yes in the app. Its key can use your connections, change dashboards and put them on your screens, and opens nothing else of the app.
- A reTerminal and the server prove to each other that they have the same key, without sending it. A screen that fetches pictures, like a TRMNL, does send its key.
- When Aplat is away, a reTerminal looks for it on your network and stays only with one that has the key. A stranger who answers learns the name and version of the screen. Someone who stands between both and passes every word on can see what it shows, but cannot listen or install firmware.
- **Your own network has to be safe.** Aplat speaks http. Only what someone says to a screen is encrypted. Who listens in your network can see what is on your screens and take the key of a browser or an agent. So do not put Aplat on the internet, and use a VPN from outside.
- A screen takes new firmware only with the signature of the key that is built into it.

## What a page can do

Agents write the dashboards, so each runs in a sandbox of Chromium, as if a stranger wrote it.

| It can | It cannot |
|---|---|
| ask your connected apps for what it says it uses | see a key, or the address of an app |
| change something in them, when its dashboard may | ask or change what its dashboard does not name |
| send something out through such an app, like a message | load or send anything on the internet by itself |

What an app lets a page change ends at the rights of the key that you gave. So give a key that can do no more than your screens should.

**Your own dashboards have no other limit,** also those that your agent or a computer that logged in put there: they can open a lock or switch off an alarm in Home Assistant when they name `call_service`. A dashboard from someone else shows first what it reads and changes, and waits for your yes. It never gets locks and alarms, also after that.
