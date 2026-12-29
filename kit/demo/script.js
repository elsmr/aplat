/** Demo as one text, for a classic script before those of a page. Only this file reads files, so only Node can load it. */
import { readFileSync } from 'node:fs'

const FILES = ['own', 'energy', 'food', 'house', 'apps', 'demo']
/** Each file is a function of its own, that gives what it exports. */
const wrapped = (name) => {
  const text = readFileSync(new URL(`${name}.js`, import.meta.url), 'utf8')
  const names = [...text.matchAll(/^export const (?:(\w+)|\[([^\]]+)\])/gm)].flatMap(([, one, more]) => one ?? more.split(',').map((each) => each.trim()))
  return `const ${name}File = (() => {\n${text.replace(/^import (\{[^}]*\}) from '\.\/(\w+)\.js'$/gm, 'const $1 = $2File').replace(/^export /gm, '')}\nreturn { ${names.join(', ')} }\n})()`
}
/** An expression that is `openDemo`. */
export const demoCode = `(() => {\n${FILES.map(wrapped).join('\n')}\nreturn demoFile.openDemo\n})()`

const inScript = (value) => JSON.stringify(value).replaceAll('<', '\\u003c')
/** The page with Demo in it, behind the doctype, or it would be drawn as pages of long ago, and before anything else of the page runs. `options` are those of `openDemo` that are JSON. */
export const withDemo = (html, options) => html.replace(/^((?:\s|<!--[^]*?-->)*<!doctype[^>]*>)?/i, (start) =>
  `${start}<script>Object.assign(window, (({ home, aplat }) => ({ home, aplat }))(${demoCode.replaceAll('</script', '<\\/script')}({ ...${inScript(options)}, say: (text) => console.error(text) })))</script>`)
