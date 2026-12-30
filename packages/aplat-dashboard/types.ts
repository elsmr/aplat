/** The files that a page can have, and as what a browser gets them. */
import { stripTypeScriptTypes } from 'node:module'
import { extname } from 'node:path'

export const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.ts': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
}
/** Spaces take the place of the types, so an error in the page names the line of the file. What cannot be read is an error in the page too. */
const withoutTypes = (path: string, code: string) => {
  try {
    return stripTypeScriptTypes(code)
  } catch (error) {
    const { message, stack } = error as Error
    // Node says the line only at the top of the stack.
    const line = stack?.match(/^\S*:(\d+)\n/)?.[1]
    return `throw new SyntaxError(${JSON.stringify(`${path.replace(/^\//, '')}${line ? `, line ${line}` : ''}: ${message}`)})`
  }
}
/** A file as a browser gets it. */
export const typed = (path: string, bytes: Buffer | null) => {
  const kind = extname(path).toLowerCase()
  return bytes && { type: TYPES[kind] ?? 'application/octet-stream', bytes: kind === '.ts' ? Buffer.from(withoutTypes(path, bytes.toString())) : bytes }
}
