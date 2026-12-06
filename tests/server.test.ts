import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { WebSocket } from 'ws'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from '../netlify/server/app.ts'
import { memoryStore } from '../netlify/server/storage.ts'
import type { ChainStore } from '../netlify/server/storage.ts'
import type { ChainView, LiveMessage } from '../src/protocol.ts'

const host = '1'.repeat(64)
const giver = '2'.repeat(64)
const other = '3'.repeat(64)
const cleanup: (() => void)[] = []

async function start(store: ChainStore, devShell?: URL) {
  const app = createApp(store, devShell)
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

const presence = (messages: LiveMessage[]) => messages.findLast((message) => 'watching' in message)
const last = (messages: LiveMessage[]) => messages.findLast((message) => message.type === 'snapshot')

afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close()
})

it('serves the local SPA shell only on frontend routes while keeping HTTP and WebSocket API routes live', async () => {
  const shell = new URL('../index.html', import.meta.url)
  const app = await start(memoryStore(), shell)
  const html = await readFile(shell, 'utf8')
  for (const path of ['/create', '/create/', '/chain/demo?source=share', `/chain/gc-${'a'.repeat(24)}`]) {
    const response = await request(app.origin, path)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    const result = await response.text()
    if (path.startsWith('/create')) expect(result).toBe(html)
    else expect(result).toContain('<div id="root"></div>')
  }
  const head = await fetch(`${app.origin}/create`, { method: 'HEAD' })
  expect(head.status).toBe(200)
  expect(await head.text()).toBe('')
  expect((await request(app.origin, '/chain/demo/extra')).status).toBe(404)
  expect((await request(app.origin, '/create', undefined, {})).status).toBe(404)
  expect(await (await request(app.origin, '/api/chains/demo')).json()).toMatchObject({ id: 'demo' })
  const watcher = await watch(app.origin, '/api/chains/demo')
  await expect.poll(() => last(watcher.messages)?.chain.id).toBe('demo')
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
  await expect.poll(() => presence(watcher.messages)?.names).toEqual(['guest', 'Host'])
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
  for (const viewer of [watcher, recipient]) {
    await expect.poll(() => viewer.messages.find((message) => message.type === 'transit')).toMatchObject({
      fromName: 'Giver', toName: 'Host', event: { type: 'sent', from: 1, to: 0, fromName: 'Giver' },
    })
  }
  const late = await watch(app.origin, path)
  await expect.poll(() => last(late.messages)?.chain.spot).toBe('sent')
  expect(late.messages.some((message) => message.type === 'transit')).toBe(false)
  const lateClosed = once(late.ws, 'close')
  late.ws.close()
  await lateClosed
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
  await expect.poll(() => presence(watcher.messages)?.watching).toBe(1)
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

it('fans out valid reactions, caps bursts per connection, and refills without writing to Blobs', async () => {
  const store = memoryStore()
  const write = vi.spyOn(store, 'write')
  const app = await start(store)
  const path = '/api/chains/demo'
  const first = await watch(app.origin, path)
  const second = await watch(app.origin, path)
  await expect.poll(() => presence(first.messages)?.watching).toBe(2)
  write.mockClear()
  const clock = vi.spyOn(performance, 'now')
  const count = (messages: LiveMessage[]) => messages.filter((message) => message.type === 'reaction').length
  const reaction = (viewer: typeof first, value: string) => viewer.ws.send(JSON.stringify({ type: 'reaction', reaction: value }))
  try {
    clock.mockReturnValue(1_000_000)
    reaction(first, 'unknown')
    for (let i = 0; i < 7; i++) reaction(first, 'heart')
    // A reaction from the other connection is still accepted.
    reaction(second, 'snowflake')
    await expect.poll(() => count(first.messages)).toBe(4)
    await expect.poll(() => count(second.messages)).toBe(4)
    clock.mockReturnValue(1_002_001)
    reaction(first, 'heart')
    await expect.poll(() => count(second.messages)).toBe(5)
    expect(write).not.toHaveBeenCalled()
  } finally {
    clock.mockRestore()
  }
})

it('renders and caches both image variants and injects escaped social metadata', async () => {
  const evil = '<script>"&$&</script>'
  const store = memoryStore()
  const write = vi.spyOn(store, 'writeImage')
  const read = vi.spyOn(store, 'readImage')
  const app = await start(store, new URL('../index.html', import.meta.url))
  const created = await request(app.origin, '/api/chains', host, {
    title: evil, name: evil, wish: '<image href="file:///dev/null"/>', format: 'digital', ceiling: 0,
  })
  const chain = await created.json() as ChainView
  const apiPath = '/api/chains/' + chain.id
  const page = '/chain/' + chain.id
  expect((await request(app.origin, apiPath + '/keepsake.png')).status).toBe(404)
  expect((await request(app.origin, apiPath + '/og.png')).status).toBe(404)
  const open = await (await request(app.origin, page)).text()
  expect(open).toContain(`${app.origin}/gift-chain-og.png`)
  expect(open).toContain('&lt;script&gt;&quot;&amp;$&amp;&lt;/script&gt; · Gift Chain')
  expect(open).not.toContain(evil)
  expect((await request(app.origin, apiPath + '/actions', host, { type: 'close' })).status).toBe(200)
  for (const [name, height] of [['keepsake.png', 1500], ['og.png', 630]] as const) {
    const first = await request(app.origin, apiPath + '/' + name)
    expect(first.status).toBe(200)
    expect(first.headers.get('content-type')).toBe('image/png')
    const png = Buffer.from(await first.arrayBuffer())
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, height])
    const second = await request(app.origin, apiPath + '/' + name)
    expect(Buffer.from(await second.arrayBuffer())).toEqual(png)
    expect(write).toHaveBeenCalledWith(`${chain.id}/2/papercut-v2/${name}`, png)
    expect(read.mock.calls.filter(([key]) => key.endsWith(name))).toHaveLength(2)
  }
  expect(write).toHaveBeenCalledTimes(2)
  const complete = await (await request(app.origin, page + '?rejoin=' + host)).text()
  expect(complete).toContain(`${app.origin}${apiPath}/og.png`)
  expect(complete).toContain('name="twitter:card" content="summary_large_image"')
  expect(complete).not.toContain(host)
}, 15_000)
