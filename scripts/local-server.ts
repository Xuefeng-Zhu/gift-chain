import { createApp } from '../netlify/server/app.ts'
import { memoryStore } from '../netlify/server/storage.ts'

const app = createApp(memoryStore())
await app.start()
app.server.listen(Number(process.env.GIFT_CHAIN_PORT ?? 8787), '127.0.0.1', () => {
  console.log('Gift Chain API and WebSocket server ready.', app.server.address())
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => app.stop())
