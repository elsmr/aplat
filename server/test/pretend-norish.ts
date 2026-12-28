import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'

export const KEY = 'made-up-key'
export const uuid = (n: number) => `6f1c2a7e-8b5d-4c1e-9f2a-${String(n).padStart(12, '0')}`
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

const grocery = (n: number, name: string, more = {}) => ({
  id: uuid(n), recipeIngredientId: null, name, ingredientId: null, unit: null as string | null, amount: null as number | null, purchaseAmount: null,
  isDone: false, sortOrder: n, version: 1, recurringGroceryId: null, storeId: null as string | null, ...more,
})
const day = (days: number) => {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toLocaleDateString('sv')
}

/** The part of Norish that we use, written from https://docs.norish.dev/reference/api, with a kitchen that does not exist. */
export const pretendNorish = async () => {
  const data = {
    groceries: [grocery(1, 'Milk', { amount: 2, unit: 'l', storeId: uuid(91) }), grocery(2, 'Bread'), grocery(3, 'Soap', { storeId: uuid(90), isDone: true })],
    stores: [{ id: uuid(91), name: 'Market', sortOrder: 2, version: 1, aisles: [] }, { id: uuid(90), name: 'Chemist', sortOrder: 1, version: 1, aisles: [] }] as object[],
    planned: [
      { id: uuid(20), date: day(1), slot: 'Dinner', sortOrder: 1, itemType: 'recipe', recipeId: uuid(50), title: null, version: 1, recipeName: 'Soup', recipeImage: `/recipes/${uuid(50)}/soup.png`, servings: 4, calories: 300 },
      { id: uuid(21), date: day(0), slot: 'Lunch', sortOrder: 1, itemType: 'note', recipeId: null, title: 'Leftovers', version: 1, recipeName: null, recipeImage: null, servings: null, calories: null },
    ] as object[],
    recipe: {
      id: uuid(50), name: 'Soup', servings: 4, prepMinutes: 10, cookMinutes: 20, totalMinutes: null, systemUsed: 'metric', version: 1,
      recipeIngredients: [
        { ingredientName: 'water', amount: 1, amountMax: 1.5, unit: 'l', order: 2, systemUsed: 'metric' },
        { ingredientName: 'leek', amount: 0.3333333, amountMax: null, unit: null, order: 1, systemUsed: 'metric' },
        { ingredientName: 'water', amount: 4, amountMax: null, unit: 'cups', order: 2, systemUsed: 'us' },
      ],
      steps: [{ step: 'Cook', order: 2, systemUsed: 'metric' }, { step: `Cut, see [stock](id:${uuid(51)})`, order: 1, systemUsed: 'metric' }],
      images: [{ id: uuid(60), image: `/recipes/${uuid(50)}/big.png`, order: 1, version: 1 }, { id: uuid(61), image: `/recipes/${uuid(50)}/soup.png`, order: 0, version: 1 }],
    } as object,
    pictures: { [`/recipes/${uuid(50)}/soup.png`]: { type: 'image/png', bytes: PNG } } as Record<string, { type: string, bytes: Buffer }>,
  }
  /** `slow` in ms by the start of the path, `status` answers everything with that. `before` runs just before a tick counts. */
  const mood = { slow: {} as Record<string, number>, status: 0, before: () => {} }
  const heard: string[] = []

  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    const path = request.url!.replace(/^\/api\/v1/, '')
    heard.push(`${request.method} ${path}`)
    const json = (status: number, content: unknown) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(content))
    const answer = ((): [number, unknown] => {
      if (request.headers['x-api-key'] !== KEY) return [401, { message: 'Missing or invalid API credentials' }]
      if (mood.status) return [mood.status, {}]
      if (path === '/groceries' && request.method === 'POST') {
        data.groceries = [...data.groceries, grocery(4, JSON.parse(Buffer.concat(chunks).toString()).name)]
        return [200, data.groceries.slice(-1)]
      }
      if (path === '/groceries') return [200, data.groceries]
      if (path === '/stores') return [200, data.stores]
      if (path.startsWith('/planned-recipes?')) return [200, data.planned]
      if (path === '/planned-recipes' && request.method === 'POST') {
        const { recipeId, date, slot, title } = JSON.parse(Buffer.concat(chunks).toString())
        if (!date || !slot || !recipeId === !title) return [400, {}]
        const id = uuid(30 + data.planned.length)
        data.planned = [...data.planned, { id, date, slot, sortOrder: 1, itemType: 'recipe', recipeId, title: null, version: 1, recipeName: 'Soup', recipeImage: null, servings: 4, calories: 300 }]
        return [200, { id }]
      }
      const [, planned, version] = /^\/planned-recipes\/([^/?]+)\?version=(\d+)$/.exec(path) ?? []
      if (planned && request.method === 'DELETE') {
        const known = Object(data.planned.find((one) => Object(one).id === planned))
        if (!known.id) return [404, { message: 'Not found' }]
        if (known.version !== Number(version)) return [200, { success: false, stale: true }]
        data.planned = data.planned.filter((one) => one !== known)
        return [200, { success: true, stale: false }]
      }
      if (path === `/recipes/${uuid(50)}`) return [200, data.recipe]
      if (path === '/recipes/search') return [200, { recipes: [data.recipe], total: 1 }]
      const [, id, what] = /^\/groceries\/([^/]+)\/(done|undone)$/.exec(path) ?? []
      if (!id || request.method !== 'PATCH') return [404, { message: 'Not found' }]
      mood.before()
      const known = data.groceries.find((one) => one.id === id)
      if (!known) return [404, { message: 'Grocery not found' }]
      if (known.version !== JSON.parse(Buffer.concat(chunks).toString()).version) return [200, { grocery: null, stale: true }]
      const next = { ...known, isDone: what === 'done', version: known.version + 1 }
      data.groceries = data.groceries.map((one) => (one.id === id ? next : one))
      return [200, { grocery: next, stale: false }]
    })()
    const frozen = structuredClone(answer)
    await wait(Object.entries(mood.slow).find(([start]) => path.startsWith(start))?.[1] ?? 0)
    const picture = data.pictures[path]
    if (picture && request.headers['x-api-key'] === KEY) return response.writeHead(200, { 'content-type': picture.type }).end(picture.bytes)
    if (mood.status === 429) response.setHeader('retry-after', '60')
    if (mood.status === 302) response.setHeader('location', `${url}/elsewhere`)
    json(...frozen)
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  return {
    url, data, mood, heard,
    /** Someone else changes something, so its version goes up. */
    touch: (n: number) => { data.groceries = data.groceries.map((one) => (one.id === uuid(n) ? { ...one, version: one.version + 1 } : one)) },
    stop: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections() }),
  }
}
