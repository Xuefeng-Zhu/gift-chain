import { getStore } from '@netlify/blobs'
import type { Chain } from './chain.ts'

export type StoredChain = { chain: Chain; etag: string }
export type ChainStore = {
  readImage(key: string): Promise<Buffer | null>
  writeImage(key: string, png: Buffer): Promise<void>
  read(id: string): Promise<StoredChain | null>
  write(chain: Chain, etag?: string): Promise<boolean>
}

export function blobStore(): ChainStore {
  const store = getStore({ name: 'gift-chain-v1', consistency: 'strong' })
  const images = getStore({ name: 'gift-chain-images-v1', consistency: 'strong' })
  return {
    async readImage(key) {
      const bytes = await images.get(key, { type: 'arrayBuffer' })
      return bytes ? Buffer.from(bytes) : null
    },
    async writeImage(key, png) {
      await images.set(key, Uint8Array.from(png).buffer, { onlyIfNew: true })
    },
    async read(id) {
      const item = await store.getWithMetadata(id, { type: 'json' })
      if (!item) return null
      if (!item.etag) throw new Error('Netlify Blobs returned a chain without an ETag.')
      return { chain: item.data as Chain, etag: item.etag }
    },
    async write(chain, etag) {
      const result = await store.setJSON(chain.id, chain, etag ? { onlyIfMatch: etag } : { onlyIfNew: true })
      return result.modified
    },
  }
}

export function memoryStore(): ChainStore {
  const entries = new Map<string, StoredChain>()
  const images = new Map<string, Buffer>()
  return {
    async readImage(key) { return images.get(key) ?? null },
    async writeImage(key, png) { images.set(key, png) },
    async read(id) {
      return structuredClone(entries.get(id) ?? null)
    },
    async write(chain, etag) {
      if (entries.get(chain.id)?.etag !== etag) return false
      entries.set(chain.id, { chain: structuredClone(chain), etag: String(chain.version) })
      return true
    },
  }
}
