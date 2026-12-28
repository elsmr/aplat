import assert from 'node:assert/strict'
import type { Aplat } from './aplat.ts'

/** Makes the server take us for someone elsewhere in the home. */
export const ELSEWHERE = { 'x-forwarded-for': '192.0.2.1' }

/** An agent on another computer, that has only the address of `/mcp` and the key that the person gave it. */
export const openAgent = async ({ at, ask }: Aplat, name = 'An agent') => {
  const { key } = await ask('devices', { name })
  const post = async (method: string, params: object = {}) => {
    const answer = await fetch(at('mcp'), { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), headers: { ...ELSEWHERE, authorization: `Bearer ${key}` } })
    const { result, error } = await answer.json()
    assert.ok(result, `${method}: ${JSON.stringify(error)}`)
    return result
  }
  await post('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name } })
  return {
    key,
    tools: async (): Promise<readonly string[]> => (await post('tools/list')).tools.map((one: { name: string }) => one.name),
    use: async (tool: string, input: object = {}) => {
      const { content, isError = false } = await post('tools/call', { name: tool, arguments: input })
      const picture = content.find(({ type }: { type: string }) => type === 'image')?.data
      return { isError: isError as boolean, text: content.map(({ text = '' }) => text).join('\n') as string, picture: picture ? Buffer.from(picture, 'base64') : null }
    },
  }
}
