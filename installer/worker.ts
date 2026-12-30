/** Beside the page, for Cloudflare: firmware comes from the release that it belongs to, at our own address, because the page may talk to no other and GitHub does not answer pages of others. */
type Env = { ASSETS: { fetch: (request: Request) => Promise<Response> } }

export default {
  fetch: async (request: Request, { ASSETS }: Env) => {
    const [, file, version] = new URL(request.url).pathname.match(/^\/install\/firmware\/((\d+\.\d+\.\d+|dev)\.(?:bin|licenses\.txt))$/) ?? []
    if (!file) return ASSETS.fetch(request)
    const { ok, body } = await fetch(`https://github.com/elsmr/aplat/releases/download/${version === 'dev' ? version : `v${version}`}/${file}`)
    return ok ? new Response(body, { headers: { 'content-type': file.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'application/octet-stream' } }) : new Response('There is no such firmware.', { status: 404 })
  },
}
