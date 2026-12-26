# The examples

Each is a whole dashboard: copy its folder. `ask` in `dashboard.json` is what someone said to get it. `server/node_modules/.bin/electron kit/draw.ts` draws them all, and says what is cut off or too small.

Names of things (`sensor.washing_machine_state`, `calendar.noor`) stand at the top of each page and are always different in another home.

| Example | Uses | How sure |
|---|---|---|
| morning | `ha` calendar, states | From the code of worker connect, not tried on a real home |
| | `open-meteo` request | Asked for real on 26 December 2026, same fields |
| | `bvg` request `/stops/<id>/departures` | Asked for real at `https://v6.bvg.transport.rest`, same fields. Only Berlin, and not in the catalog |
| cook | `norish` | From the code of worker connect. That a step names its minutes is a guess, else it counts five |
| glance | `ha` states, calendar | As above. That a washing machine says `complete` is a **guess**, it differs by brand |
| week | `ha` calendar, `norish` | As above. Calendars for birthdays and for who cooks are an idea, not something that is there |
| energy | `ha` history | As above |
| | `awattar` request `/v1/marketdata` | Asked for real at `https://api.awattar.de`, same fields. Germany and Austria, and not in the catalog |
| film | `skoop` list_downloads, list_library | From its source code. It cannot be connected yet, and a page cannot get its posters: **guess** |
| | `ha` call_service with `skoop://play/<id>/<episode>` | `remote.turn_on` with an address is in the documentation of Home Assistant, the address in the source of Skoop. Together **never tried** |
| photo | `immich` request | From its documentation. Not tried |
| desk | `google-calendar` list_events | From the documentation of Google's own MCP server, which needs a sign-in. The title of an attachment is a **guess**. Not in the catalog |
| | `github` search_pull_requests | Name and input from its documentation. The answer is as in GitHub's API: **guess** |
| | `linear` list_issues | Name and input from its published list. The fields of an answer and the state `started` are a **guess** |

The photos are [Reine, Norway](https://commons.wikimedia.org/wiki/File:Reine,_Norway_(Unsplash).jpg) and [Lofoten, Norway](https://commons.wikimedia.org/wiki/File:Lofoten,_Norway_(Unsplash_dVV1h3odR9s).jpg), both CC0. The posters are drawn for this.
