# Working on Aplat

Once in each checkout: `pnpm install`. It needs Node 26 and pnpm, and [rustup](https://rustup.rs) for the crates.

```sh
node check.ts                             # lint, types and tests of what changed since main, and of what depends on it
node check.ts server/src/door.ts          # as if this file changed. Also a folder, a package like app, or several
node check.ts server/test/door.test.ts    # one test
node check.ts e2e/home.test.ts            # one flow from the outside, with a server, a screen and a browser of its own
node check.ts e2e                         # all flows
node check.ts all                         # everything, as before a release: about ten minutes
```

It prints only what is wrong, and ends with 1 then. Run it before each commit, and the flows after a change of what people see.

## Dashboards: always with our own tools

For each change in `dashboards/`, work as somebody who makes a dashboard does. Never look at a page in another way, like a script or a server of your own. When one of these tools is wrong or misses something, mend the tool first: whoever uses Aplat has the same problem.

1. `node cli/aplat.ts dev dashboards/home` in the background, from before the first change until the last. It shows the page in the emulator, loads it again at each save, and says its address and all that is wrong. Read what it says after each save.
2. `node cli/aplat.ts dashboard picture dashboards/home` and look at the picture. Also with `--state empty`, `many`, `long` and `away`, and with `--on trmnl`.
3. The MCP server `aplat` is that of the Aplat on this computer (`.mcp.json`). `dashboard_get` first: the one at home has needs and choices of its own, so give `dashboard_write` only the files that you changed. Then `dashboard_look`, which has the real data. `screen_show` puts it on the wall, only when the person asks for that.

Home is strict TypeScript, and what a page can ask for is typed in `packages/aplat-kit/aplat.d.ts`. Aplat only takes the types out of a `.ts` file, so nothing is built; `node check.ts dashboards` checks them.

More is in `cli/README.md` and `skills/aplat-dashboard/SKILL.md`.

## Checks

- Many work here at the same time: a test takes a free port (`server/test/port.ts`) and a folder of its own, that goes away by itself (`server/test/temp.ts`).
- No test waits in real time: `hurry()` in `server/test/clock.ts` lets timers go faster.
- What folders may use of each other is in `packages/rules.test.ts`, and which package is for what in `docs/README.md`.
- A new file outside the known folders needs a line in the table of `check.ts`.
- The firmware only builds with the tools of Espressif, see `firmware/run`. No check does that.
