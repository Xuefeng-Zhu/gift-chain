import { once } from 'node:events'
import { WebSocket } from 'ws'
import { afterEach, expect, it } from 'vitest'
import { createApp } from '../netlify/server/app.ts'
import { memoryStore } from '../netlify/server/storage.ts'
import type { ChainStore } from '../netlify/server/storage.ts'
import type { ChainView, LiveMessage } from '../src/protocol.ts'

const host = '1'.repeat(64)
const giver = '2'.repeat(64)
const other = '3'.repeat(64)
const cleanup: (() => void)[] = []

async function start(store: ChainStore) {
  const app = createApp(store)
  cleanup.push(() => app.stop())
  await app.start()
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const address = app.server.address()
  if (!address || typeof address === 'string') throw new Error('No listening address')
  return { ...app, origin: `http://127.0.0.1:${address.port}` }
}

function request(origin: string, path: string, key?: string, body?: unknown) {
  return fetch(origin + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
}

async function watch(origin: string, path: string, key?: string) {
  const ws = new WebSocket(origin.replace('http:', 'ws:') + path + '/live')
  const messages: LiveMessage[] = []
  ws.on('message', (data) => messages.push(JSON.parse(data.toString()) as LiveMessage))
  cleanup.push(() => ws.terminate())
  await once(ws, 'open')
  ws.send(JSON.stringify({ type: 'subscribe', token: key }))
  return { ws, messages }
}

const last = (messages: LiveMessage[]) => messages.findLast((message) => message.type === 'snapshot')

afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close()
})

it('serves HTTP and WebSocket clients, protects private gifts, and rehydrates after restart', async () => {
  const store = memoryStore()
  const app = await start(store)
  const demo = await request(app.origin, '/api/chains/demo')
  expect(((await demo.json()) as ChainView).links).toHaveLength(5)
  const create = { title: 'HTTP chain', name: 'Host', wish: 'A festive note', format: 'digital', ceiling: 0 }
  expect((await request(app.origin, '/api/chains', undefined, create)).status).toBe(401)
  const made = await request(app.origin, '/api/chains', host, create)
  expect(made.status).toBe(201)
  const chain = await made.json() as ChainView
  const path = `/api/chains/${chain.id}`
  expect(await (await request(app.origin, '/api/chains', host, create)).json()).toMatchObject({ id: chain.id })
  const watcher = await watch(app.origin, path)
  const recipient = await watch(app.origin, path, host)
  await expect.poll(() => watcher.messages.at(-1)?.watching).toBe(2)
  expect(last(watcher.messages)?.chain.you).toBeUndefined()
  expect(last(recipient.messages)?.chain.you?.host).toBe(true)

  const claim = { type: 'claim', name: 'Giver', linkId: chain.current.id }
  const [first, second] = await Promise.all([giver, other].map((key) => request(app.origin, path + '/actions', key, claim)))
  expect([first.status, second.status].sort()).toEqual([200, 409])
  const winningKey = first.ok ? giver : other
  const claimed = await (first.ok ? first : second).json() as ChainView
  const slotId = claimed.you!.slotId!
  expect(await (await request(app.origin, path, winningKey)).json()).toMatchObject({ you: { stage: 'claimed' } })
  const submission = { type: 'send', linkId: claim.linkId, slotId, gift: { kind: 'note', format: 'digital', amount: 0, message: 'Private poem' } }
  expect((await request(app.origin, path + '/actions', winningKey, submission)).status).toBe(200)
  await expect.poll(() => last(recipient.messages)?.chain.you?.incoming?.message).toBe('Private poem')
  await expect.poll(() => last(watcher.messages)?.chain.spot).toBe('sent')
  expect(JSON.stringify(watcher.messages)).not.toContain('Private poem')
  const giftId = last(recipient.messages)!.chain.you!.incoming!.id
  expect((await request(app.origin, path + '/actions', host, { type: 'confirm', giftId })).status).toBe(200)
  await expect.poll(() => last(watcher.messages)?.chain.event?.type).toBe('confirmed')
  expect(last(watcher.messages)?.chain.current.wish).toBe('A festive note')
  const posted = await request(app.origin, path + '/actions', winningKey, { type: 'wish', wish: 'A winter drawing', slotId })
  expect(posted.status).toBe(200)
  await expect.poll(() => last(watcher.messages)?.chain.current.wish).toBe('A winter drawing')
  const disconnected = once(recipient.ws, 'close')
  recipient.ws.close()
  await disconnected
  await expect.poll(() => watcher.messages.at(-1)?.watching).toBe(1)
  const restarting = once(watcher.ws, 'close')
  app.stop()
  expect((await restarting)[0]).toBe(1012)

  const replacement = await start(store)
  expect(await (await request(replacement.origin, path, winningKey)).json()).toMatchObject({ current: { wish: 'A winter drawing' }, you: { name: 'Giver' } })
  const rejoined = await watch(replacement.origin, path, winningKey)
  await expect.poll(() => last(rejoined.messages)?.chain.current.wish).toBe('A winter drawing')
})

it('rate-limits writes and rejects malformed request bodies', async () => {
  const app = await start(memoryStore())
  const path = '/api/chains/demo/actions'
  expect((await request(app.origin, path, giver, { data: 'x'.repeat(9000) })).status).toBe(413)
  const responses = await Promise.all(Array.from({ length: 30 }, () => request(app.origin, path, giver, { type: 'nonsense' })))
  expect(responses.some((response) => response.status === 429 && response.headers.get('retry-after') === '60')).toBe(true)
})
