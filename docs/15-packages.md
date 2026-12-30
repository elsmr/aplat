# A dashboard is a package

A dashboard is a folder with a `package.json`, as npm has them, and an `index.html`. The field `aplat` says what it is for Aplat. It has only its pages and what it can connect to: no made-up data, and nothing of the home it was made in. It need not be on npm: Aplat takes it from a git address or a zip.

```
home/
  package.json
  index.html      the page, in the root of the folder
  home.js ...     its own css, js or TypeScript, pictures and fonts, beside it or in folders
  README.md  LICENSE
```

**Aplat never runs `scripts`, never installs `dependencies` and never asks npm.** What is in the folder is what runs. A dashboard that is built with tools has its built files in the repository. TypeScript needs no building: a page gets each `.ts` file without its types. Of a folder from others Aplat takes at most 100 files and 10 MB, only kinds of files that a page can have, no links, and no code with an address on the internet in it. What starts with a dot or stands in `test/` stays behind. "Download" gives the same kinds of files and no others.

## Month: needs nothing

```json
{
  "$schema": "https://raw.githubusercontent.com/elsmr/aplat/main/packages/aplat-dashboard/package.schema.json",
  "name": "aplat-month",
  "version": "1.0.0",
  "description": "The time, the date and this month, with today in black.",
  "author": "Elias Meire",
  "license": "MIT",
  "type": "module",
  "aplat": {
    "title": "Month",
    "choices": {
      "top": { "ask": "Above the month", "of": ["Time and date", "Its name"] },
      "start": { "ask": "A week starts on", "of": ["Monday", "Sunday"] },
      "weeks": { "ask": "Numbers of the weeks", "of": ["No", "Yes"] }
    }
  }
}
```

## Home: can use much, needs none of it

Shortened: the real one is [`dashboards/home/package.json`](../dashboards/home/package.json).

```json
{
  "$schema": "https://raw.githubusercontent.com/elsmr/aplat/main/packages/aplat-dashboard/package.schema.json",
  "name": "aplat-home",
  "version": "1.0.0",
  "description": "What matters at this moment, and every room of your home. It can switch your lamps, heating and music.",
  "author": "Elias Meire",
  "license": "MIT",
  "type": "module",
  "repository": { "type": "git", "url": "git+https://github.com/elsmr/aplat.git", "directory": "dashboards/home" },
  "aplat": {
    "title": "Home",
    "connections": {
      "ha": { "actions": ["energy_history"] },
      "norish": { "actions": ["get_planned_recipes", "get_recipe", "plan_recipe", "add_grocery"] }
    },
    "things": {
      "lights": { "kind": "light", "can": ["dim"], "many": true },
      "heating": { "kind": "climate", "can": ["set", "mode"], "many": true },
      "mood.tv": { "ask": "The scene for watching TV", "kind": "scene", "can": ["start"] }
    },
    "choices": {
      "dinner": { "ask": "When you eat", "of": ["19:00", "17:00", "18:00", "20:00"] },
      "calendars": { "ask": "Calendars", "none": "All of them", "from": ["ha", "states", { "kind": "calendar" }], "many": true }
    },
    "messages": ["read", "seen"],
    "alone": ["", "?page=Calendar", "?page=Food"]
  }
}
```

## The fields

Of npm Aplat reads `description` (at most 300 letters), `author` (only the name is shown), `license`, `version` and `name`. All may be missing. The folder in Aplat is called like `name`, without a scope and without `aplat-` in front.

In `aplat` only `title` has to be there:

| Field | What it says |
|---|---|
| `title` | what people read, at most 100 letters |
| `connections` | the apps that it asks, by their id: `{ "actions": [...] }`. A page can call nothing else. With `"required": true` it is of no use without that app |
| `things` | what it shows and switches of the home, each under a name of its own: `kind`, `can`, `ask`, and `many` for all of that kind. `"required": true` as above, not with `many` |
| `choices` | what someone chooses: `ask` with one of `of` (a few words, the first is usual), `"files": "image"`, `from` (things that an app knows, with `many` and `none`), or only `example` (a text). Until somebody chose, the page gets the first word, no picture, `null` (with `many` an empty list), or the example |
| `messages` | what it does with the messages of its screen: `read`, `seen` |
| `alone` | at most three addresses in it that a screen keeps for when the server is away. Usually `[""]` |
| `block` | the file with one part that other dashboards can use. `index.html` is then its example |
| `ask` | what someone would say to an agent to get it. For the examples |

Aplat passes over a field that it does not know, so that a newer package works in an older Aplat. The schema marks it in an editor. That schema, `packages/aplat-dashboard/package.schema.json`, is made from the one that Aplat reads with, `PACKAGE` in `packages/aplat-dashboard/dashboard.ts`: `node packages/aplat-dashboard/schema.ts`.

What a person chose is never in a package: it is in `choices.json`, and the pictures that they added are in `own/`. Aplat writes both beside it, leaves them out of every zip, and passes over them in a package from elsewhere. An update or going back never touches them. In a dashboard from before they can be anywhere: when it becomes a package, all pictures that any version of its choices names go to `own/`. Without its connections a dashboard is seen with the Demo data of Aplat: a home that does not exist, which fits any package. There a choice with `from` that nobody made takes something of that made-up home. Nothing of the real home is in it, and no app is asked.

## More in one repository, and versions

Every folder with such a `package.json` and an `index.html` is a dashboard, at any depth: in this repository `dashboards/home` and each folder in `kit/examples`. One installs it by the address of its folder, or of the repository and then chooses.

A version is a tag of the repository like `v1.2.0` (`v1` and `1.2` count too, `v2.0.0-beta` does not), for all dashboards in it at once. Without tags it is the newest commit. `version` in `package.json` is for people and npm, the tag decides.

## Dashboards from before

A folder with a `dashboard.json` and no `aplat` in a `package.json` goes on as it is, in every old version and every backup. Aplat turns that form into this one each time it reads it, and never changes a folder by itself. In it `uses` and `optional` are `connections`, `needs` is `things`, and there `optional` had to be said and not `required`. "Download" gives it in the new form, and an agent that changes it writes the new form.
