# aplat-api

All that Aplat can do for a program, and the way into one. The command `aplat`, the tools of agents over MCP and your own script use the same list. For Node.

```js
import { connect, signIn } from '@elsmr/aplat-api'

// Once. Somebody says yes in the app. Keep what you get where only you can read it: it opens your Aplat.
const login = await signIn('192.168.0.5', {
  name: 'Night light',
  say: ({ sign, page }) => console.log(`Say yes to ${sign} at ${page}`),
})

const aplat = connect(login) // { address: 'http://192.168.0.5:4180', key: '...' }
const { screens } = await aplat.use('screen_list')
await aplat.use('screen_show', { screen: screens[0].id, dashboard: 'month' })
```

## `connect({ address, key })`

It asks nothing until you use it, and remembers nothing.

| | |
|---|---|
| `use(name, input)` | does one of the list and gives its answer: `screen_list`, `screen_show`, `screen_remove`, `screen_schedule`, `screen_picture`, `dashboard_list`, `dashboard_get`, `dashboard_install`, `dashboard_update`, `dashboard_copy`, `dashboard_delete`, `connection_list`, `connection_try`. Your editor knows what each wants and gives |
| `publish(id, { files, version, overwrite })` | puts a dashboard in it, as a new version. `files` is a `Map` or an object with all its files by their path, like `index.html`, each as text or as a `Uint8Array`. `version` is the one that you started from, `null` for a new dashboard. When somebody changed it since, this fails, unless `overwrite` is true. Gives `{ version, isWaiting }`: it waits when somebody has to say yes first |
| `download(id)` | gives `{ zip, version, isFromOthers }`. `zip` is a zip file as a `Uint8Array`, with a folder that has the files |
| `signOut()` | Aplat forgets this key |

What only a person may do is not in it, like saying yes to a dashboard from others, keys, or whether anything may change at home. `ONLY_A_PERSON` has that list.

## When it fails

Everything fails with an `AplatError`, that comes from this package too. Its `message` is a sentence for a person, its `reason` is for your program:

```js
import { AplatError } from '@elsmr/aplat-api'

try {
  await aplat.use('screen_show', { screen: 'hall', dashboard: 'month' })
} catch (error) {
  if (!(error instanceof AplatError)) throw error
  if (error.reason === 'offline') console.log('Later, then.')
  else console.log(error.message) // There is no screen "hall" in the settings.
}
```

| `reason` | |
|---|---|
| `wrong-input` | that is not what it wants, and nothing was sent: `Give "screen": The id of the screen.` |
| `offline` | nobody answers there: `There is no Aplat that answers at http://192.168.0.5:4180.` |
| `not-aplat` | something else answers there |
| `signed-out` | the key does not open it, or somebody took it out in the app. `signIn` again |
| `refused` | Aplat says why, like above. Of `signIn` also when somebody says no, or nobody says yes for ten minutes |
| `changed` | only of `publish`: somebody changed it since |
| `outdated` | one of the two is too old for this, see below |

`signIn` waits until somebody says something. Give it a `signal`, like `AbortSignal.timeout(60_000)`, to stop sooner. Then it fails as `fetch` does.

## Between versions

This holds from 1.0 on. Until then the list can still change, and the notes of a release say so.

- **Your program is older than Aplat:** it goes on. What is in the list keeps its name, what it needs and what it gives. It can give more, and that is passed over.
- **Aplat is older than your program:** all that it knows works. For the rest it says `outdated`, with a sentence: `The Aplat at http://192.168.0.5:4180 does not know this, so it is older than this program. Update it.` For something new in an input that it does know, it says `refused` and names that.

## The list

`COMMANDS` has all of it, each with a sentence, and a [valibot](https://valibot.dev) schema for what goes in and what comes out. `TOOLS` has those of agents by their name, `USES` the names of those that `use` takes, and `TYPED` what one types after `aplat`. `/schedule` has when a screen goes from one dashboard to the next, `/ways` where the data of a try comes from.

```ts
import { TOOLS } from '@elsmr/aplat-api'

console.log(TOOLS.screen_remove.says) // Takes a dashboard off a screen. It stays in Aplat.
```
