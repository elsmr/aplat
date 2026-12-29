# A dashboard for Aplat

A small web page for an e-ink screen on a wall, always on, in black and white. People look at it for a second while they walk by. Nothing here is built or installed: the files in this folder are what runs.

- `package.json`: the field `aplat` has the title, the `connections` that the page asks and the `choices` of who uses it.
- `index.html`: the page. `/kit/kit.css` and `/kit/blocks.js` are there for every page, and it loads nothing from the internet.

## Way of working

1. `aplat dev` shows it as on the screen, with made-up data, and follows every save. What is wrong stands in its output too. While it runs, `/kit/blocks.js` at the same address has all blocks, each with a comment.
2. `aplat picture` writes `.aplat/picture.png` and says what is too small, cut off or broken. Look at the picture as if you walk by, and make it better.
3. Look at it too with `--screen trmnl`, and with `--state empty`, `many`, `long` and `away`.

Never write data into the page, so that the real data of each home can take its place. If something is missing in the made-up data, the page gets `null`.
