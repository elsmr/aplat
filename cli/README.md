# aplat

Makes a dashboard on your own computer. It needs Node 24 or newer and a browser, and no Aplat.

```sh
aplat create my-dashboard   # a new one, or: aplat get https://github.com/ada/walls
cd my-dashboard
aplat dev                   # opens it as on the screen, and follows every save
aplat picture               # .aplat/picture.png, and what is wrong with it
```

It is not on npm yet. In a checkout of this repository: `cd cli && pnpm add -g .` puts the command `aplat` on this computer. That is a link, so it is always as new as the checkout.

`aplat dev` shows the page with the [Demo](../kit/demo) home, which can be pressed. The arrow keys are the buttons of the screen, Escape cleans the glass. Other screens and data are in the bar on top, and in the address: `?screen=trmnl&state=empty&at=2026-12-29T18:00`. What is wrong stands on the page and in the terminal.

**For an agent:** the terminal gives the address and all errors, `aplat picture` the picture. It ends with 1 when something is wrong. `AGENTS.md` in a new dashboard has the rules for e-ink.

## Parts

- `aplat.ts`: the commands. `create.ts`, `get.ts`, `dev.ts` and `picture.ts` do them.
- `page/`: what the browser runs. `dev.js` is the page around the glass, `draw.js` and `glass.js` bring the page into the emulator, `filter.js` is for a browser that cannot do that, and `bridge.js` is in the page itself: `window.home`, `window.aplat`, the keyboard and lists that turn.
- `template/`: a new dashboard.

What a page can ask for is in [`kit/aplat.d.ts`](../kit/aplat.d.ts). `test/contract.test.ts` holds the server and Demo to it. How true the picture is: [docs/16](../docs/16-dev.md).
