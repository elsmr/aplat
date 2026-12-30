# aplat-core

What comes from outside goes through a [valibot](https://valibot.dev) schema, once, and a mistake is told in words for a person. All else in Aplat builds on this, so only what has no other place is here: now that is one file.

```ts
import { readJson } from '@elsmr/aplat-core'
import * as v from 'valibot'

const LAMP = v.strictObject({ name: v.string(), level: v.pipe(v.number(), v.maxValue(100, 'A lamp goes to 100.')) })
const said = (text: string) => { try { return readJson(LAMP, text).name } catch (error) { return (error as Error).message } }

console.log(said('{ "name": "Desk", "level": 40 }')) // Desk
console.log(said('{ "name": "Desk", "level": 140 }')) // A lamp goes to 100.
console.log(said('{ "level": 40 }')) // Give "name"
console.log(said('{ "name": "Desk", "level": "low" }')) // "level" must be a number.
```

- `read(schema, value)`, `readJson(schema, text)` give the value or fail in words. `readOr(schema, text, other)` gives `other` then.
- `listOf`, `eachOf`, `eachInEach` take only what fits, for files that Aplat writes itself. `maybe` and `whatFits` do that inside a schema, for the answers of apps: those get new versions without us.
- `jsonSchemaOf` makes the JSON Schema that agents and editors read. `about`, `canMiss` and `inside` say what a schema says about itself.
