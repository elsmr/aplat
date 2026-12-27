import type { Sharing } from './share.ts'

type Answer = { code: number, type: string, body: string | Buffer, more?: Record<string, string> }

const HTML = 'text/html; charset=utf-8'
const JSON_TYPE = 'application/json'
const POLICY = { 'content-security-policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff' }
const escape = (text: string) => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`)
const nameFrom = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'shared'

const page = (title: string, body: string, script: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title>
<style>
  body { max-width: 44rem; margin: 4rem auto; padding: 0 1.5rem; font: 18px/1.5 system-ui, sans-serif; color: #111; background: #fff }
  h1 { font-size: 2rem; line-height: 1.15; margin: 0 0 .5rem } li { margin: .4rem 0 } img { width: 100%; border: 1px solid #ccc; border-radius: 8px }
  input { font: inherit; padding: .5rem .75rem; border: 1px solid #999; border-radius: 8px } button { font: inherit; font-weight: 600; padding: .6rem 1.2rem; border: 0; border-radius: 99px; background: #111; color: #fff } small { color: #555 }
</style>
${body}<p id="said" role="status"></p>
<script>
  const said = document.querySelector('#said')
  const post = async (path, body) => {
    const answer = await fetch(path, { method: 'POST', body })
    const told = await answer.json()
    if (!answer.ok) throw new Error(told.problem)
    return told
  }
  const run = (work) => async (event) => { event.preventDefault(); said.textContent = 'One moment…'; try { await work(event.target) } catch ({ message }) { said.textContent = message } }
  ${script}
</script>`

const askFor = () => page('Something from someone else', `<h1>Something from someone else</h1><p>Choose the file that you got. You see it with made-up data first, and nothing in your home is asked.</p>
<form><input type="file" name="file" accept=".aplat" required> <button>Open it</button></form>`,
`document.querySelector('form').onsubmit = run(async (form) => { location = '/shared/' + (await post('/api/shared', form.file.files[0])).id })`)

const askYes = ({ id, name, about, words, seen, isNew, isPart, mark }: Awaited<ReturnType<Sharing['asking']>>) => page(name, `<h1>${escape(name)}</h1><p>${escape(about)}</p>
${seen[0] ? `<img alt="With made-up data" src="data:image/png;base64,${seen[0].picture.toString('base64')}"><p><small>With made-up data.</small></p>` : ''}
<h2>${isNew ? 'If you say yes' : 'It asks for more than before'}</h2><ul>${words.map((one) => `<li>${escape(one)}</li>`).join('')}</ul><p>If it ever wants more than this, you are asked again.</p>
<form>${isNew && !isPart ? `<label>Name <input name="name" value="${nameFrom(name)}" pattern="[a-z0-9][a-z0-9\\-]*" maxlength="32" required></label> ` : ''}<button>${isNew ? 'Yes, take it' : 'Yes, it may'}</button></form><p><small>If not, close this page. Then ${isNew ? 'nothing is saved' : 'it goes on without'}.</small></p>`,
`document.querySelector('form').onsubmit = run(async (form) => { const { dashboard } = await post('/api/shared/${id}', JSON.stringify({ name: form.name.value, mark: '${mark}' })); form.remove(); said.textContent = 'Done. It is called "' + dashboard + '".' })`)

/** The page where a person opens a file and says yes, and the commands behind it. Null for any other address. */
export const answerShared = async (sharing: Sharing, method: string, path: string, body: () => Promise<Buffer>): Promise<Answer | null> => {
  const [, api, what = ''] = path.match(/^(\/api)?\/shared(?:\/([a-z0-9-]+|files\/[a-z0-9-]+\.aplat))?$/) ?? []
  if (!path.startsWith('/shared') && !api) return null
  const json = (value: unknown): Answer => ({ code: 200, type: JSON_TYPE, body: JSON.stringify(value, (name, one) => (name === 'picture' ? Buffer.from(one.data ?? one).toString('base64') : one)) })
  try {
    if (!api && method === 'GET') {
      if (!what) return { code: 200, type: HTML, body: askFor(), more: POLICY }
      if (!what.startsWith('files/')) return { code: 200, type: HTML, body: askYes(await sharing.asking(what)), more: POLICY }
      const file = await sharing.sent(what.slice('files/'.length, -'.aplat'.length))
      if (file) return { code: 200, type: JSON_TYPE, body: file, more: { 'content-disposition': `attachment; filename="${what.slice('files/'.length)}"` } }
    }
    if (api && method === 'GET' && what) return json(await sharing.asking(what))
    if (api && method === 'POST' && !what) return json(await sharing.take(await body()))
    if (api && method === 'POST') return json({ dashboard: await sharing.agree(what, Object(JSON.parse((await body()).toString()))) })
    return { code: 404, type: JSON_TYPE, body: '{"problem":"There is no such page."}' }
  } catch (error) {
    const { message } = error as Error
    return api ? { code: 400, type: JSON_TYPE, body: JSON.stringify({ problem: message }) } : { code: 400, type: HTML, body: page('Not now', `<h1>Not now</h1><p>${escape(message)}</p>`, ''), more: POLICY }
  }
}
