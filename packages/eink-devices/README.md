# eink-devices

What e-ink devices are like: size, shades, buttons and other parts, how the glass changes and what is around it, and how a computer finds one over USB. Only data. Every number in [`devices.ts`](devices.ts) says where it is from.

```ts
import { devices } from '@elsmr/eink-devices'

const { name, width, height, dpi, parts } = devices['kobo-clara']
console.log(`${name}: ${Math.round(width / dpi * 25.4)} by ${Math.round(height / dpi * 25.4)} mm, with ${parts.map((part) => part.kind).join(' and ')}`)
// Kobo Clara: 91 by 123 mm, with display
```

- `@elsmr/eink-devices`: `devices`, all by their model, `known`, those with a glass that we know, and the types. Needs nothing else, so a browser can have it.
- `@elsmr/eink-devices/schema`: the same types as [valibot](https://valibot.dev) schemas, for a device that somebody else describes: `v.parse(DEVICE, one)`.

A new device is one entry in `devices.ts`.
