# The design of Aplat

The brand and the components of the app. [brand.md](brand.md) says what makes it recognisable: read it, and look at `brand.png`, before you design anything.

```sh
pnpm dev     # all components on one page, in light and dark
pnpm check   # the types
```

(`pnpm install` comes first, once, anywhere in this repository.)

| | |
|---|---|
| `tokens.css` | every colour, size and time, for light and for dark. Plain CSS |
| `styles.css` | gives those values to Tailwind under the names that components use. The app imports it |
| `components/` | one file for each, and `index.ts` with what the app gets. The icons are in `Icon.tsx`, by what they say |
| `page/Kit.tsx` | the page that shows them all |
| `mode.js` | light or dark, before the first paint |
| `fonts/`, `logo/`, `logos/` | our typeface, our logo, and the logos of apps that bring data |

## To change something

- **A colour or a size:** in `tokens.css`, also under `.dark`. Text needs a contrast of 4.5 to 1 with what is behind it, and the edge of a control 3 to 1.
- **How a component looks:** the classes in its file. Only colours of `styles.css` exist: `bg-red-500` does nothing. Look at the page in light, in dark and as narrow as a phone.
- **An option of a component:** `pnpm check` in `app/` says who used it.

## To add a component

1. Is it there already? Look at the page first. What only one page needs stays in `app/src/parts`.
2. `components/Name.tsx`, one component with that name. Its options are types, and a comment above it says what it is for. It takes a `className` for its place, not for its look.
3. A line in `components/index.ts`, and a `Part` in `page/Kit.tsx` that says when to use it and shows its states.

What opens, floats or takes keys stands on [Base UI](https://base-ui.com), which brings the keys, the focus and the words for screen readers. Do not build that again.

`fonts/OFL.txt` is the licence of Special Gothic. The logos of apps belong to their owners.
