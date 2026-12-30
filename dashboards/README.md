# What comes with Aplat

`home` is the dashboard for a home. The others are examples.

Each is a whole dashboard, a package as in [docs/15](../docs/15-packages.md): copy its folder, or install it by its address. `ask` in its `package.json` is what someone said to get it. `server/node_modules/.bin/electron server/draw.ts` draws them all in the home of Demo, and says what is cut off or too small.

Names of things in a home are `choices`. None of them needs a connection to be seen: without one the place of its data stays empty, and in Demo it is there.

## A repository of your own

A repository with dashboards for others is made of the same folders, one for each:

```
walls/
  README.md
  LICENSE
  kitchen/
    package.json     its title, what it can connect to and what one can choose
    index.html       the page, with its own css, js and pictures next to it
  week/
    ...
```

1. Start from one of your own dashboards: "Download" gives such a folder as a zip. Or copy a folder from here.
2. Put the folders in a public repository, at GitHub or any other place with git over https. A `LICENSE` says what others may do with them.
3. Send the address of the repository or of one folder. Others install it from there, and see it in Demo with what it wants before they say yes.
4. Is there something new? Make a release with a tag like `v1.2.0`. It counts for all folders, and only who has one that changed is told. Without tags each commit counts.

A folder has at most 100 files and 10 MB, no links, and no address of somewhere else in its code. What no page can have is left out when someone installs it.

## What they use

**time**, **month** and **frame** (Photo) use nothing, so they are right as soon as a screen is there.

| Example | Uses | How sure |
|---|---|---|
| today | `calendar` list_events | From the code of our connection. Not tried with a real calendar |
| morning | `calendar` list_events | As today |
| | `ha` states | From the code of our connection. Not tried on a real home |
| | `open-meteo` request | Asked for real on 26 December 2026, same fields |
| | `bvg` request `/stops/<id>/departures` | Asked for real at `https://v6.bvg.transport.rest`, same fields. Only Berlin |
| cook | `norish` | From the code of our connection. That a step names its minutes is a guess, else it counts five |
| glance | `ha` states, calendar | As above. That a washing machine says `complete` is a **guess**, it differs by brand |
| week | `calendar` list_events, `norish` | As today and cook. Calendars for birthdays and for who cooks are an idea: nobody has them by itself |
| energy | `ha` history | As above |
| | `awattar` request `/v1/marketdata` | Asked for real at `https://api.awattar.de`, same fields. Germany |
| film | `skoop` list_downloads, get_picture | Asked of a real Skoop with made-up films, same fields. Skoop is not public yet and not in the catalog. `get_picture` is of Aplat, for every MCP server |
| | `ha` call_service with `skoop://play/<id>/<episode>` | `remote.turn_on` with an address is in the documentation of Home Assistant, the address in the source of Skoop. Together **never tried** |
| photo | `immich` request | From its documentation. Not tried |
| desk | `google-calendar` list_events | From the documentation of Google's own MCP server, which needs a sign-in. The title of an attachment is a **guess**. Not in the catalog |
| | `github` search_pull_requests | Name and input from its documentation. The answer is as in GitHub's API: **guess** |
| | `linear` list_issues | Name and input from its published list. The fields of an answer and the state `started` are a **guess** |

The photos in `packages/aplat-kit/photos` are [Reine, Norway](https://commons.wikimedia.org/wiki/File:Reine,_Norway_(Unsplash).jpg) and [Lofoten, Norway](https://commons.wikimedia.org/wiki/File:Lofoten,_Norway_(Unsplash_dVV1h3odR9s).jpg), both CC0. The posters are drawn for Demo.
