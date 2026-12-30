# aplat-kit

All that a page on a screen can use, and a home that does not exist to try it in.

```ts
import { openDemo } from '@elsmr/aplat-kit/demo'

const screen = { name: 'Hall', width: 800, height: 480, dpi: 124, shades: 2, touch: false, isLive: false }
const { home } = openDemo({ screen, dashboard: { needs: { desk: { kind: 'light', can: ['dim'] } } } })
const next = () => new Promise<any>((done) => { home.listen(({ things }: any) => done(things.desk)) })

await home.act('desk', 'dim', 40)
const { label, level } = await next()
console.log(`${label}: ${level} %`) // Desk: 40 %
```

| | |
|---|---|
| `@elsmr/aplat-kit` | `things.ts`: what each kind of thing has, and what one can do with it, as [valibot](https://valibot.dev) schemas with the types from them. `THING` is as a connection gives it, `SEEN` as a page gets it, and `ACTIONS` has what a page may change |
| `/aplat.d.ts` | the types of `window.home` and `window.aplat`, all that a page can ask for |
| `/demo` | `openDemo` gives both for the made-up home, with empty lists, long texts or apps that are away too. `/demo/script` puts it into a page, before its own scripts |
| `/blocks.js`, `/page.js`, `/icons.js`, `/picture.js`, `/kit.css`, `/fonts`, `/photos` | what a page loads itself. In Aplat and in `aplat dev` they are at `/kit/`, as they are here: plain JavaScript without a build and without dependencies |
| `/preload.cjs`, `/hold.cjs`, `/keyboard.cjs`, `/scroll.cjs`, `/given.css`, `/keyboard.css` | what every page gets without asking: the bridge to the server, holding, the keyboard and lists that turn |

`node --test packages/aplat-kit/test/*.js` tries it. `server/test/contract.test.ts` holds the server to the same names and types.
