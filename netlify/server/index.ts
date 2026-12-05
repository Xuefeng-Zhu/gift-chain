import { onShutdown, onStart } from '@netlify/server'
import type { Config } from '@netlify/server'
import { createApp } from './app.ts'
import { blobStore } from './storage.ts'

export const config = {
  path: ['/api/chains', '/api/chains/*'],
  size: 'small',
  scale: { min: 0, max: 1 },
} satisfies Config

let app: ReturnType<typeof createApp> | undefined

onStart(async () => {
  app = createApp(blobStore())
  await app.start()
  app.server.listen(Number(process.env.PORT))
})

onShutdown(() => app?.stop())
