# aplat

Makes a dashboard on your own computer. It needs Node 24.2 or newer and a browser, and no Aplat. Nothing is installed outside the folder.

```sh
npm create @elsmr/aplat@latest my-dashboard   # or: npx @elsmr/aplat dashboard get https://github.com/ada/walls
cd my-dashboard && npm install
npm run dev                            # opens it as on the screen, and follows every save
npm run picture                        # .aplat/picture.png, and what is wrong with it
npm run push                           # puts it in your Aplat, and asks where that is the first time
```

With pnpm: `pnpm create @elsmr/aplat my-dashboard`, `pnpm install`, `pnpm dev`, `pnpm picture` and `pnpm push`. In the folder all other commands are there too: `npx @elsmr/aplat screen show kitchen my-dashboard`, or `pnpm aplat ...`.

First a thing, then what to do with it. `npx @elsmr/aplat`, `aplat dashboard`, `aplat screen` and `aplat connection` say all that there is. Agents have the same over MCP, like `dashboard_look`: both come from one list, [`server/src/commands.ts`](../server/src/commands.ts), where each has a contract for what goes in and comes out.

| With your own Aplat | |
|---|---|
| `aplat login` | asks to use it, and somebody says yes in the app. `aplat logout` ends that |
| `aplat dev` | has Live in its bar then. What you press happens |
| `aplat dashboard list`, `get`, `publish` | from there and back. What somebody changed there is never replaced without `--over` |
| `aplat dashboard install`, `update`, `copy`, `delete` | those that are in it, without a folder here |
| `aplat screen list`, `show`, `remove`, `schedule`, `picture` | what is on a screen, and when |
| `aplat connection try --live` | asks a real app |

**What a computer that logged in may do:** use the connections for the pages that somebody makes on it, with only what their package.json names, and put dashboards in Aplat and on its screens. In `aplat dev` never locks or alarms, and no scenes or scripts. What it publishes is on the screens that have that dashboard at once. Only one that `aplat dashboard get` took from others waits in the app for a yes: the first time, and when it wants more than that yes was for. Until then the screens keep the one before. The key is in `~/.config/aplat/login.json`, only for the user. Under Settings, Access one takes a computer out, and it is out at once.

**`aplat dev` always begins in Demo.** Live comes only from the bar on top, that the page cannot reach: it is of another origin. The first time in a folder the bar asks whether you trust its code, unless `npm create @elsmr/aplat` made it here. **A page that you trust can use all that its package.json names, and can send away what it reads there:** a browser cannot forbid that as Aplat does on a screen. The address in the terminal has a key behind the #, so no other program or user of this computer gets to your home either.

In a checkout of this repository all of it runs without a build: `node cli/create.ts my-dashboard`, and `node cli/aplat.ts dev my-dashboard`.

`aplat dev` shows the page with the [Demo](../packages/aplat-kit/demo) home, which can be pressed. The arrow keys are the buttons of the screen, Escape cleans the glass. Other screens and data are in the bar on top, and in the address: `?screen=trmnl&state=empty&at=2026-12-29T18:00`. The bar has one port and the page the next. What is wrong stands on the page and in the terminal.

**For an agent:** the terminal gives the address and all errors, `aplat dashboard picture` the picture. It ends with 1 when something is wrong. `AGENTS.md` in a new dashboard has the rules for e-ink.

## Parts

- `aplat.ts`: the commands and their help. A file for each does the work, and `create.ts` begins a project. `live.ts` is between a page and the own Aplat.
- `page/`: what the browser runs. `bar.js` is the bar and the only way to the real home, `emulator.js` the glass below it, `draw.js` brings the page into the emulator, `filter.js` is for a browser that cannot do that, and `bridge.js` is in the page itself: `window.home`, `window.aplat`, the keyboard and lists that turn.
- `template/`: a new dashboard.
- `pack.ts`: the two packages for npm, `@elsmr/aplat` and `@elsmr/create-aplat`. Node takes no TypeScript from `node_modules`, so in there the command is JavaScript. `e2e/create.test.ts` uses them as somebody does who has nothing else.

What a page can ask for is in [`aplat.d.ts`](../packages/aplat-kit/aplat.d.ts). `server/test/contract.test.ts` holds the server and Demo to it. How true the picture is: [docs/16](../docs/16-dev.md).
