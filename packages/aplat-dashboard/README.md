# aplat-dashboard

What a dashboard is: a package with a page, whose `package.json` says what it needs of a home. [docs/15](../../docs/15-packages.md) has the format in words. This reads it from a text, a zip or a public Git repository, makes a zip, and says what is wrong with a page that was drawn. It comes from strangers, so all that is not as it should be is refused, and nothing in it runs.

```ts
import { fromZip, zipOf } from '@elsmr/aplat-dashboard/zip'

const files = new Map(Object.entries({
  'package.json': JSON.stringify({ aplat: { title: 'Washing', things: { machine: { kind: 'sensor' } } } }),
  'index.html': '<!doctype html><p>Done',
}).map(([path, text]) => [path, Buffer.from(text)]))

const taken = fromZip(zipOf('washing', files))
if ('folders' in taken) throw new Error('There is more than one in it, so choose.')
console.log(`${taken.dashboard.name} needs ${Object.keys(taken.dashboard.needs)}`) // Washing needs machine
```

| | |
|---|---|
| `@elsmr/aplat-dashboard` | `readPackage(text)` gives what a `package.json` says, checked by a schema, `PACKAGE`. What someone chooses for it is here too: `readChosen`, `choicesFor` |
| `/zip`, `/repository` | `fromZip(bytes)`, `fromRepository(address)`: the files of one, or the folders to choose from. `zipOf(name, files)`. `newerOf(origin)` says whether there is a newer version |
| `/origin` | where one from others is from, as a schema and types |
| `/package` | `readFolder(files)`: the rules for one from others. `isWanted(path)`: what goes along |
| `/types` | which files a page can have, and `typed`, that takes the types out of a `.ts` |
| `/panel` | `panels`: what a page sees of each device that we know |
| `/check`, `/measure.js` | `measure` runs inside a page and finds text that is too small, cut off or on top of other text. `wordsFor(panel, found)` says that |
| `/schema`, `/package.schema.json` | the format for editors. After a change: `node packages/aplat-dashboard/schema.ts` |
