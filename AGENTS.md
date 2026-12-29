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

- Many work here at the same time: a test takes a free port (`server/test/port.ts`) and a folder of its own, that goes away by itself (`server/test/temp.ts`).
- No test waits in real time: `hurry()` in `server/test/clock.ts` lets timers go faster.
- A new file outside the known folders needs a line in the table of `check.ts`.
- The firmware only builds with the tools of Espressif, see `firmware/run`. No check does that.
